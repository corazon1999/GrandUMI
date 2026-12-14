using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text.Json;
using GrandUMI;
using GrandUMI.Persistence;

// 仅连接本机隔离实例。多回环源地址避免耗尽系统动态端口，不修改系统网络设置。
if (args is ["delta"])
{
    MeasureDelta();
    return;
}
if (args is ["fixture"])
{
    PrepareAccounts();
    return;
}
if (args.Length != 3 || !int.TryParse(args[0], out var port) || port is < 1024 or > 65535
    || !int.TryParse(args[1], out var count) || count is < 1 or > 100_000
    || !int.TryParse(args[2], out var rounds) || rounds is < 1 or > 100)
{
    Console.Error.WriteLine("用法：ConcurrencyProbe <本机端口> <连接数> <心跳轮数> 或 ConcurrencyProbe delta / fixture");
    Environment.ExitCode = 2;
    return;
}

var endpoint = new Uri($"ws://127.0.0.1:{port}/ws");
var source = 0;
using var handler = new SocketsHttpHandler
{
    UseProxy = false,
    AllowAutoRedirect = false,
    ConnectCallback = async (_, token) =>
    {
        while (true)
        {
            var index = Interlocked.Increment(ref source);
            if (index > 200_000) throw new IOException("本机压测端口不足");
            var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try
            {
                socket.Bind(new IPEndPoint(IPAddress.Parse($"127.0.0.{2 + index / 20000}"), 20000 + index % 20000));
                await socket.ConnectAsync(IPAddress.Loopback, port, token);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch (SocketException e) when (e.SocketErrorCode is SocketError.AddressAlreadyInUse or SocketError.AccessDenied)
            {
                socket.Dispose();
            }
            catch { socket.Dispose(); throw; }
        }
    },
};
using var transport = new HttpMessageInvoker(handler);
using var http = new HttpClient(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false });
var clients = new ClientWebSocket[count];
var samples = new double[count];
var options = new ParallelOptions { MaxDegreeOfParallelism = 256 };
var watch = Stopwatch.StartNew();
try
{
    await CheckServer(0);
    var hello = """{"proto":"MsgSecret","vesion":"0.999","supportsStateDelta":true}"""u8.ToArray();
    for (var start = 0; start < count; start += 10_000)
    {
        var end = Math.Min(count, start + 10_000);
        await Parallel.ForEachAsync(Enumerable.Range(start, end - start), options, async (i, ct) =>
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            var client = clients[i] = new ClientWebSocket();
            client.Options.KeepAliveInterval = Timeout.InfiniteTimeSpan;
            await client.ConnectAsync(endpoint, transport, timeout.Token);
            await Exchange(client, hello, null, timeout.Token);
        });
        Console.WriteLine($"握手成功 {end}，累计 {watch.Elapsed.TotalSeconds:F2} 秒");
        await CheckServer(end);
    }

    for (var round = 1; round <= rounds; round++)
    {
        watch.Restart();
        await Parallel.ForEachAsync(Enumerable.Range(0, count), options, async (i, ct) =>
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            var id = $"{round}-{i}";
            var ping = JsonSerializer.SerializeToUtf8Bytes(new { proto = "MsgPing", id });
            var begin = Stopwatch.GetTimestamp();
            await Exchange(clients[i], ping, id, timeout.Token);
            samples[i] = Stopwatch.GetElapsedTime(begin).TotalMilliseconds;
        });
        watch.Stop();
        Array.Sort(samples);
        double Percentile(double fraction) => samples[(int)Math.Ceiling(count * fraction) - 1];
        Console.WriteLine($"第 {round} 轮收到 {count} 条心跳，耗时 {watch.Elapsed.TotalSeconds:F3} 秒，" +
            $"每秒 {count / watch.Elapsed.TotalSeconds:F0} 条，往返 P50 {Percentile(.5):F2} 毫秒，" +
            $"P95 {Percentile(.95):F2} 毫秒，P99 {Percentile(.99):F2} 毫秒");
        await CheckServer(count);
        if (round < rounds && watch.Elapsed < TimeSpan.FromSeconds(2))
            await Task.Delay(TimeSpan.FromSeconds(2) - watch.Elapsed);
    }

    await Parallel.ForEachAsync(clients, options, async (client, ct) =>
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(15));
        await client.CloseAsync(WebSocketCloseStatus.NormalClosure, "", timeout.Token);
    });
    await Task.Delay(1000);
    await CheckServer(0);
}
finally
{
    foreach (var client in clients) client?.Dispose();
}

async Task CheckServer(int expected)
{
    var metrics = await http.GetStringAsync($"http://127.0.0.1:{port}/metrics");
    long Read(string key) => long.Parse(metrics.Split('\n').Single(line => line.StartsWith(key + " ")).Split(' ')[1]);
    var connected = Read("grandumi_connections");
    var drops = Read("grandumi_websocket_dropped_messages_total");
    Console.WriteLine($"服务端连接 {connected}，丢弃 {drops}，工作集 {Read("grandumi_process_working_set_bytes") / 1048576} MiB，" +
        $"托管堆 {Read("grandumi_gc_heap_bytes") / 1048576} MiB");
    if (connected != expected || drops != 0 || Read("grandumi_ready") != 1)
        throw new InvalidOperationException("服务端连接数、丢弃数或就绪状态异常");
}

static async Task Exchange(ClientWebSocket client, byte[] request, string? id, CancellationToken ct)
{
    await client.SendAsync(request.AsMemory(), WebSocketMessageType.Text, true, ct);
    var buffer = new byte[512];
    var size = 0;
    while (true)
    {
        var frame = await client.ReceiveAsync(buffer.AsMemory(size), ct);
        size += frame.Count;
        if (frame.MessageType != WebSocketMessageType.Text || size == buffer.Length)
            throw new IOException("响应类型或长度异常");
        if (frame.EndOfMessage) break;
    }
    using var packet = JsonDocument.Parse(buffer.AsMemory(0, size));
    var root = packet.RootElement;
    var proto = root.GetProperty("proto").GetString();
    if (id is null ? proto != "MsgSecret" || !root.GetProperty("result").GetBoolean()
        : proto != "MsgPing" || root.GetProperty("id").GetString() != id)
        throw new IOException("握手失败或心跳编号不匹配");
}

// 只在独立的新目录预置混合压测所需的虚拟账号，绝不打开已有玩家库或读取共享库配置。
static void PrepareAccounts()
{
    var root = Path.GetFullPath(Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")
        ?? throw new InvalidOperationException("请先设置 GrandUMI 测试临时目录"));
    if (!Directory.Exists(root) || OperatingSystem.IsWindows() &&
        !root.StartsWith(@"E:\GrandUMI-Temp\", StringComparison.OrdinalIgnoreCase))
        throw new InvalidOperationException("请使用项目临时目录，Windows 上通过 GrandUmiTemp.ps1 获取");
    var directory = Path.Combine(root, $"ws-fixture-{Guid.NewGuid():N}");
    var path = Path.Combine(directory, "players.db");
    Directory.CreateDirectory(directory);
    using (File.Open(path, FileMode.CreateNew)) { }
    var players = new PlayerDataStore(path);
    players.Initialize();
    var names = Enumerable.Range(0, 160).Select(i => $"soak_localprobe_{i}").ToArray();
    foreach (var name in names) players.Login(name);
    var auth = new AccountAuthenticationStore(players, new SharedAccountDatabase(path));
    auth.Initialize();
    foreach (var name in names)
    {
        var result = auth.Authenticate(name, "load-test", null);
        if (!result.Success) throw new InvalidOperationException(result.Message);
    }
    Console.WriteLine(directory);
}

static void MeasureDelta()
{
    // 每一帧使用新对象，同一视角的观众共享当前帧和上帧。计入首次编码，不计套接字开销。
    var cards = Enumerable.Range(0, 50).Select(i => new { id = i, number = $"OP15-{i:000}", power = 5000 }).ToArray();
    object Frame(int tick) => new { proto = "MsgGameState", tick, lastAction = "EndTurn",
        my = new { cards, life = 5 }, opponent = new { cards, life = 4 }, turnCount = tick };
    const int viewers = 1000;
    const int frames = 100;
    // 按时间预热两版，避免把分层编译开销计入耗时较短的一版。
    var warmup = Stopwatch.StartNew();
    do { Run(10); } while (warmup.ElapsedMilliseconds < 1500);
    for (int round = 1; round <= 5; round++)
    {
        var allocated = GC.GetAllocatedBytesForCurrentThread();
        var watch = Stopwatch.StartNew();
        var bytes = Run(frames);
        watch.Stop();
        allocated = GC.GetAllocatedBytesForCurrentThread() - allocated;
        Console.WriteLine($"第 {round} 轮，同视角 {viewers} 人，{frames} 帧，耗时 {watch.Elapsed.TotalMilliseconds:F2} 毫秒，" +
            $"分配 {allocated} 字节，编码输出共 {bytes} 字节");
    }

    long Run(int frameCount)
    {
        var previous = SnapshotWireCodec.Encode(Frame(0), true, null, -1, 0);
        long bytes = 0;
        for (int tick = 1; tick <= frameCount; tick++)
        {
            var current = Frame(tick);
            var next = previous;
            for (int i = 0; i < viewers; i++)
            {
                next = SnapshotWireCodec.Encode(current, true, previous.NewBaseline, previous.Tick, previous.DeltasSinceFull);
                bytes += next.Bytes.Length;
            }
            previous = next;
        }
        return bytes;
    }
}
