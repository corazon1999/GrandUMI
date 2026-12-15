using System.Buffers;
using System.Net.WebSockets;
using System.Text.Json;
using GrandUMI;
using GrandUMI.Persistence;

namespace ShardLab;

internal sealed class PacketBuffer(int limit) : IDisposable
{
    private byte[] _buffer = ArrayPool<byte>.Shared.Rent(256);
    public async ValueTask<ReadOnlyMemory<byte>> Read(WebSocket socket, CancellationToken ct)
    {
        var length = 0;
        while (true)
        {
            if (length == _buffer.Length)
            {
                var next = ArrayPool<byte>.Shared.Rent(Math.Min(length * 2, limit + 1));
                _buffer.CopyTo(next, 0);
                ArrayPool<byte>.Shared.Return(_buffer, clearArray: true);
                _buffer = next;
            }
            var part = await socket.ReceiveAsync(_buffer.AsMemory(length, Math.Min(_buffer.Length, limit + 1) - length), ct);
            if (part.MessageType == WebSocketMessageType.Close) return default;
            length += part.Count;
            if (part.MessageType != WebSocketMessageType.Text || length > limit)
                throw new InvalidDataException("只允许长度在上限内的文本消息");
            if (!part.EndOfMessage) continue;
            if (length == 0) throw new InvalidDataException("消息为空");
            return _buffer.AsMemory(0, length);
        }
    }

    public void Dispose() => ArrayPool<byte>.Shared.Return(_buffer, clearArray: true);
}

internal sealed class Peer(Lab lab, WebSocket client)
{
    private readonly SemaphoreSlim _send = new(1, 1);
    private readonly WsSession _limits = new() { Socket = client };
    private ClientWebSocket? _backend;
    private CancellationTokenSource _life = null!;
    private Task? _reader;
    private string? _account;
    private bool _delta;
    private bool _hello;
    private static readonly byte[] Basic = Hello(false);
    private static readonly byte[] Delta = Hello(true);
    private static byte[] Hello(bool enabled) => JsonSerializer.SerializeToUtf8Bytes(
        new { proto = "MsgSecret", Secret = "", result = true, vesion = "0.999", stateDeltaEnabled = enabled });

    internal static bool AcceptReply(string expected, string? received)
    {
        if (received == expected) return true;
        // 在线人数广播也会发给尚未完成握手或正在登录的连接。
        if (received == "MsgOnlineCount") return false;
        throw new IOException("房间进程在登录期间返回非预期协议");
    }

    private static bool IsCanonicalPing(ReadOnlySpan<byte> bytes)
    {
        if (!bytes.StartsWith("{\"proto\":\"MsgPing\",\"id\":"u8)) return false;
        var reader = new Utf8JsonReader(bytes);
        for (var i = 0; i < 5; i++) if (!reader.Read()) return false;
        return reader.TokenType == JsonTokenType.String && reader.Read()
            && reader.TokenType == JsonTokenType.EndObject && !reader.Read();
    }

    public async Task Run(CancellationToken abort)
    {
        using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(abort);
        _life = lifetime;
        Interlocked.Increment(ref lab.Clients);
        try
        {
            using var buffer = new PacketBuffer(524288);
            lifetime.CancelAfter(TimeSpan.FromSeconds(15));
            while (!lifetime.IsCancellationRequested)
            {
                var bytes = await buffer.Read(client, lifetime.Token);
                if (bytes.IsEmpty) break;
                lifetime.CancelAfter(TimeSpan.FromSeconds(90));
                if (_hello && IsCanonicalPing(bytes.Span))
                {
                    if (_limits.TryConsumeRateLimit("ping", 6, 0.5))
                    {
                        await Send(bytes, lifetime.Token);
                        Interlocked.Increment(ref lab.Pings);
                    }
                    continue;
                }
                using var json = JsonDocument.Parse(bytes);
                await Dispatch(json.RootElement, bytes, lifetime.Token);
            }
        }
        catch (Exception e) when (e is IOException or OperationCanceledException or WebSocketException
            or JsonException or InvalidOperationException or InvalidDataException)
        {
            if (!lifetime.IsCancellationRequested && !abort.IsCancellationRequested)
                Interlocked.Increment(ref lab.Failures);
        }
        finally
        {
            lifetime.Cancel();
            if (_reader is not null) await _reader;
            _backend?.Dispose();
            if (_account is not null) lab.Map.Leave(_account, lifetime);
            if (client.State is WebSocketState.Open or WebSocketState.CloseReceived)
            {
                using var timeout = new CancellationTokenSource(2000);
                try { await client.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", timeout.Token); }
                catch (Exception e) when (e is WebSocketException or OperationCanceledException) { client.Abort(); }
            }
            _send.Dispose();
            Interlocked.Decrement(ref lab.Clients);
        }
    }

    private async ValueTask Send(ReadOnlyMemory<byte> bytes, CancellationToken ct)
    {
        await _send.WaitAsync(ct);
        try
        {
            // 只有客户端和后端两个读循环可以提交发送。慢连接直接施加背压，不额外堆积帧。
            var pending = client.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
            if (pending.IsCompletedSuccessfully) pending.GetAwaiter().GetResult();
            else
            {
                using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                using var registration = deadline.Token.Register(client.Abort);
                await pending;
            }
        }
        finally { _send.Release(); }
    }

    private ValueTask Reply(object data, CancellationToken ct) => Send(JsonSerializer.SerializeToUtf8Bytes(data), ct);

    private static string? Text(JsonElement obj, string key) =>
        obj.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
    private static bool Yes(JsonElement obj, string key) =>
        obj.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.True;

    private async Task Dispatch(JsonElement msg, ReadOnlyMemory<byte> bytes, CancellationToken ct)
    {
        var proto = Text(msg, "proto");
        if (proto == "MsgPing" && _hello)
        {
            if (!_limits.TryConsumeRateLimit("ping", 6, 0.5)) return;
            await Reply(new { proto, id = Text(msg, "id") }, ct);
            Interlocked.Increment(ref lab.Pings);
            return;
        }
        if (!_limits.TryConsumeRateLimit("messages", 120, 40))
            throw new InvalidDataException("请求过于频繁");
        if (!_hello && proto == "MsgSecret")
        {
            _hello = true;
            _delta = Yes(msg, "supportsStateDelta");
            await Send(_delta ? Delta : Basic, ct);
            return;
        }
        if (!_hello) throw new InvalidDataException("需要先握手");
        if (proto == "MsgLogin" && _account is null)
        {
            var name = Text(msg, "account") ?? "";
            if (!lab.InternalTokens.ContainsKey(name) || !_limits.TryConsumeRateLimit("login", 6, 0.1))
                throw new InvalidDataException("仅允许本轮虚拟账号");
            var result = lab.Auth.Authenticate(name, Text(msg, "password"), Text(msg, "authToken"),
                AccountAuthenticationIntent.SignIn, allowUnverifiedAccountClaim: false);
            if (!result.Success)
            {
                await Reply(new { proto, result = false, logStr = "实验账号登录失败" }, ct);
                return;
            }
            _account = result.Account;
            lab.Map.Bind(_account, _life);
            await Reply(new { proto, result = true, account = _account, name = _account, authToken = result.AuthToken }, ct);
            if (lab.Map.Resume(_account, _life) is int owner)
            {
                await Connect(owner, true, ct);
                Interlocked.Increment(ref lab.Reclaims);
            }
            return;
        }

        if (_account is null) throw new InvalidDataException("需要先登录");
        if (proto == "MsgLobbyActivity")
        {
            if (!_limits.TryConsumeRateLimit("lobby", 3, 0.5)) return;
            var stats = lab.Map.Snapshot();
            var zero = new { rooms = 0, matching = 0 };
            await Reply(new { proto, modes = new { casual = new { rooms = stats.Rooms, matching = stats.Waiting },
                ranked = zero, expansion = zero, hex = zero } }, ct);
            return;
        }

        if (proto == "MsgEnterMatch")
        {
            if (Text(msg, "queueKind") is not (null or "casual"))
                throw new InvalidDataException("实验仅开放默认休闲匹配");
            if (_backend is null)
            {
                var index = lab.Map.Assign(_account, _life, i => lab.Workers[i].Ready && !lab.Workers[i].Process.HasExited);
                await Connect(index, false, ct);
            }
        }
        else if (proto == "MsgSpectateRoom" && _backend is null)
        {
            var id = Text(msg, "roomId") ?? "";
            if (lab.Map.Locate(id) is not int index)
            {
                await Reply(new { proto, result = false, logStr = "找不到该实验房间" }, ct);
                return;
            }
            await Connect(index, false, ct);
            Interlocked.Increment(ref lab.Spectates);
        }
        else if (proto is not ("MsgGameAction" or "MsgPromptResponse" or "MsgRequestState" or "MsgGamePrepared"))
            throw new InvalidDataException("该命令不在实验范围内");
        if (_backend is null) throw new InvalidDataException("尚未绑定房间进程");
        await _backend.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
    }

    private async Task Connect(int index, bool resume, CancellationToken ct)
    {
        var worker = lab.Workers[index];
        if (!worker.Ready || worker.Process.HasExited) throw new IOException("原房间进程离线，拒绝跨节点重建");
        var backend = _backend = new ClientWebSocket();
        backend.Options.Proxy = null;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(15));
        await backend.ConnectAsync(worker.SocketAddress, deadline.Token);
        if (worker.Process.HasExited) throw new IOException("房间进程已退出");
        using var buffer = new PacketBuffer(524288);
        async Task Exchange(object request, string expected)
        {
            await backend.SendAsync(JsonSerializer.SerializeToUtf8Bytes(request).AsMemory(),
                WebSocketMessageType.Text, true, deadline.Token);
            for (var i = 0; i < 16; i++)
            {
                using var json = JsonDocument.Parse(await buffer.Read(backend, deadline.Token));
                var response = json.RootElement;
                if (!AcceptReply(expected, Text(response, "proto"))) continue;
                if (!Yes(response, "result") || expected == "MsgLogin" && Text(response, "account") != _account)
                    throw new IOException("房间进程握手或身份校验失败");
                return;
            }
            throw new IOException("登录期间收到过多无关通知");
        }
        await Exchange(new { proto = "MsgSecret", vesion = "0.999", supportsStateDelta = _delta }, "MsgSecret");
        await Exchange(new { proto = "MsgLogin", account = _account, authToken = lab.InternalTokens[_account!], resume }, "MsgLogin");
        Interlocked.Increment(ref lab.Upstreams);
        _reader = ReadWorker(backend, ct);
    }

    private async Task ReadWorker(WebSocket backend, CancellationToken ct)
    {
        using var buffer = new PacketBuffer(4 * 1024 * 1024);
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var bytes = await buffer.Read(backend, ct);
                if (bytes.IsEmpty) break;
                // 房间归属由游戏进程写入共享目录。大快照无需重新解析或编码。
                if (bytes.Span.StartsWith("{\"proto\":\"MsgGameState\","u8)
                    || bytes.Span.StartsWith("{\"proto\":\"MsgGameStateDelta\","u8))
                {
                    await Send(bytes, ct);
                    continue;
                }
                using var json = JsonDocument.Parse(bytes);
                var proto = Text(json.RootElement, "proto");
                if (proto is "MsgSecret" or "MsgLogin") throw new IOException("拒绝转发内部身份回包");
                // 单节点的在线人数、好友、赛季、维护等通知不代表整个实验集群。
                if (proto is "MsgGameState" or "MsgGameStateDelta" or "MsgActionRejected" or "MsgDuelOver"
                    or "MsgSpectatorList" or "MsgEnterMatch" or "MsgSpectateRoom" or "MsgMatchSuccess")
                    await Send(bytes, ct);
            }
        }
        catch (Exception e) when (e is WebSocketException or IOException or OperationCanceledException
            or JsonException or InvalidDataException or InvalidOperationException or KeyNotFoundException)
        {
            if (!ct.IsCancellationRequested) Interlocked.Increment(ref lab.Failures);
        }
        finally { _life.Cancel(); }
    }
}
