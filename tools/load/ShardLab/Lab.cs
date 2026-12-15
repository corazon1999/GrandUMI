using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;
using GrandUMI.Persistence;
using Microsoft.Data.Sqlite;

namespace ShardLab;

internal sealed class Worker(int index, int port, string nodeId)
{
    public int Index => index;
    public Uri SocketAddress { get; } = new($"ws://127.0.0.1:{port}/ws");
    public HttpClient Http { get; } = new(new SocketsHttpHandler { UseProxy = false, AllowAutoRedirect = false })
    {
        BaseAddress = new Uri($"http://127.0.0.1:{port}/"),
        Timeout = TimeSpan.FromSeconds(3)
    };
    public Process Process { get; private set; } = null!;
    public volatile bool Ready;

    public void Start(string dir)
    {
        var start = new ProcessStartInfo("dotnet")
        {
            UseShellExecute = false, CreateNoWindow = true,
            WorkingDirectory = dir, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
        };
        start.ArgumentList.Add(typeof(Lab).Assembly.Location);
        start.ArgumentList.Add("worker");
        start.ArgumentList.Add(port.ToString());
        start.ArgumentList.Add(index.ToString());
        foreach (var key in start.Environment.Keys.Where(k => k.StartsWith("GRANDUMI_", StringComparison.OrdinalIgnoreCase)).ToArray())
            start.Environment.Remove(key);
        start.Environment["GRANDUMI_NODE_ID"] = nodeId;
        start.Environment["GRANDUMI_DATA_DIR"] = dir;
        start.Environment["GRANDUMI_TEST_TEMP_ROOT"] = dir;
        start.Environment["GRANDUMI_PROTOCOL_LOG"] = "0";
        Process = Process.Start(start) ?? throw new IOException("房间进程无法启动");
        // 不把登录信息或局内数据写到实验输出。
        Process.OutputDataReceived += (_, _) => { };
        Process.ErrorDataReceived += (_, line) =>
        {
            if (line.Data?.Contains("Exception", StringComparison.Ordinal) == true)
                Console.Error.WriteLine($"房间进程 {index} 报告异常，请检查临时目录和构建环境。");
        };
        Process.BeginOutputReadLine();
        Process.BeginErrorReadLine();
    }

    public async Task Check(CancellationToken ct)
    {
        try
        {
            if (Process.HasExited) { Ready = false; return; }
            using var version = JsonDocument.Parse(await Http.GetByteArrayAsync("version", ct));
            using var response = await Http.GetAsync("ready", ct);
            Ready = version.RootElement.GetProperty("nodeId").GetString() == nodeId &&
                    response.StatusCode == HttpStatusCode.OK && !Process.HasExited;
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or KeyNotFoundException)
        {
            Ready = false;
        }
    }

    public void Stop()
    {
        Ready = false;
        Http.Dispose();
        if (Process is null) return;
        if (!Process.HasExited)
        {
            Process.StandardInput.Close();
            if (!Process.WaitForExit(5000)) Process.Kill(entireProcessTree: true);
        }
        Process.Dispose();
    }
}

// 此入口只会新建实验库和子进程。不接收外部游戏地址、账号库或共享数据目录。
internal sealed class Lab : IDisposable
{
    public Worker[] Workers { get; }
    private readonly RoomIndex _rooms;
    public Placement Map { get; }
    public AccountAuthenticationStore Auth { get; }
    public readonly Dictionary<string, string> InternalTokens = new(StringComparer.Ordinal);
    public long Clients, Pings, Upstreams, Reclaims, Spectates, Failures;
    public string Root { get; }

    internal static string NewRoot()
    {
        var root = Path.GetFullPath(Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")
            ?? throw new InvalidOperationException("需要指定独立实验根目录"));
        if (!Directory.Exists(root) || OperatingSystem.IsWindows() &&
            !root.StartsWith(@"E:\GrandUMI-Temp\", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("请通过项目临时目录脚本准备实验根目录");
        return Directory.CreateDirectory(Path.Combine(root, $"shard-{Guid.NewGuid():N}")).FullName;
    }

    public Lab(int port, int count, int accounts)
    {
        Root = NewRoot();
        var run = Path.GetFileName(Root);
        var db = Path.Combine(Root, "players.db");
        using (File.Open(db, FileMode.CreateNew)) { }
        var players = new PlayerDataStore(db);
        players.Initialize();
        for (var i = 0; i < accounts; i++) players.Login($"soak_localprobe_{i}");
        Auth = new AccountAuthenticationStore(players, new SharedAccountDatabase(db));
        Auth.Initialize();
        for (var i = 0; i < accounts; i++)
        {
            var account = $"soak_localprobe_{i}";
            var result = Auth.Authenticate(account, "load-test", null);
            if (!result.Success || result.AuthToken is null) throw new InvalidOperationException("预置隔离账号失败");
            InternalTokens.Add(account, result.AuthToken);
        }

        _rooms = new RoomIndex(Root);
        Map = new Placement(count, _rooms);
        Workers = Enumerable.Range(0, count).Select(i => new Worker(i, port + i + 1, $"{run}-{i}")).ToArray();
        // 仅复制本轮创建的虚拟账号快照，各节点独立写入。内部令牌不会下发到外部客户端。
        using var source = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = db, Pooling = false }.ToString());
        source.Open();
        foreach (var worker in Workers)
        {
            var path = Path.Combine(Root, worker.Index.ToString());
            Directory.CreateDirectory(path);
            using var target = new SqliteConnection(new SqliteConnectionStringBuilder
                { DataSource = Path.Combine(path, "players.db"), Pooling = false }.ToString());
            target.Open();
            source.BackupDatabase(target);
        }
    }

    public async Task Start(CancellationToken ct)
    {
        foreach (var worker in Workers) worker.Start(Path.Combine(Root, worker.Index.ToString()));
        for (var i = 0; i < 90; i++)
        {
            await Task.WhenAll(Workers.Select(w => w.Check(ct)));
            if (Workers.All(w => w.Ready)) return;
            if (Workers.Any(w => w.Process.HasExited)) throw new IOException("实验子进程提前退出，请核对端口和依赖");
            await Task.Delay(500, ct);
        }
        throw new TimeoutException("房间进程启动超时");
    }

    public async Task Monitor(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));
        try
        {
            while (await timer.WaitForNextTickAsync(ct))
                await Task.WhenAll(Workers.Select(w => w.Check(ct)));
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
    }

    public void Dispose()
    {
        foreach (var worker in Workers) worker.Stop();
        _rooms.Dispose();
    }

    public async Task<string> Metrics(CancellationToken ct)
    {
        var sources = await Task.WhenAll(Workers.Select(w => w.Http.GetStringAsync("metrics", ct)));
        var totals = new Dictionary<string, long>(StringComparer.Ordinal);
        var output = new StringBuilder();
        var snapshot = Map.Snapshot();
        for (var i = 0; i < sources.Length; i++)
        {
            foreach (var line in sources[i].Split('\n'))
            {
                var space = line.LastIndexOf(' ');
                if (space <= 0) continue;
                var key = line[..space];
                if (key is not ("grandumi_connections" or "grandumi_rooms" or "grandumi_room_action_queue_depth"
                    or "grandumi_websocket_dropped_messages_total" or "grandumi_room_journal_dropped_total"
                    or "grandumi_matchlog_dropped_total" or "grandumi_gc_heap_bytes" or "grandumi_process_working_set_bytes")
                    && !key.StartsWith("grandumi_observation_value_bucket{stage=\"WebSocket 发送队列\"", StringComparison.Ordinal)) continue;
                var value = long.Parse(line.AsSpan(space + 1));
                totals[key] = totals.GetValueOrDefault(key) + value;
                if (key == "grandumi_rooms") output.AppendLine($"shard_lab_rooms{{shard=\"{i}\"}} {value}");
            }
        }
        totals["shard_lab_backend_connections"] = totals["grandumi_connections"];
        totals["grandumi_connections"] = Interlocked.Read(ref Clients);
        totals["grandumi_ready"] = Workers.All(w => w.Ready) ? 1 : 0;
        totals["grandumi_gc_heap_bytes"] += GC.GetTotalMemory(false);
        totals["grandumi_process_working_set_bytes"] += Environment.WorkingSet;
        totals["shard_lab_routes"] = snapshot.Rooms;
        totals["shard_lab_online"] = snapshot.Online;
        totals["shard_lab_pings"] = Interlocked.Read(ref Pings);
        totals["shard_lab_upstreams"] = Interlocked.Read(ref Upstreams);
        totals["shard_lab_reclaims"] = Interlocked.Read(ref Reclaims);
        totals["shard_lab_spectates"] = Interlocked.Read(ref Spectates);
        totals["shard_lab_failures"] = Interlocked.Read(ref Failures);
        foreach (var pair in totals) output.AppendLine($"{pair.Key} {pair.Value}");
        return output.ToString();
    }
}
