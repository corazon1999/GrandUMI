using System.Buffers;
using System.Buffers.Text;
using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Channels;

namespace GrandUMI;

/// <summary>
/// 两条独立的物理连接共用一个有序会话。每个方向独立编号，先到的副本生效。
/// 只有最后一条线路离开才结束上层会话；不会在新登录的会话里重放旧指令。
/// </summary>
internal sealed class DualPathSocket : WebSocket
{
    private const int MaxBody = 524_288;
    private const int MaxGap = 16;
    private static readonly ConcurrentDictionary<string, DualPathSocket> Tickets = new();
    private static long _paired, _joined, _survived, _duplicates, _gaps;
    internal static long Paired => Interlocked.Read(ref _paired);
    internal static long Joined => Interlocked.Read(ref _joined);
    internal static long Survived => Interlocked.Read(ref _survived);
    internal static long Duplicates => Interlocked.Read(ref _duplicates);
    internal static long Gaps => Interlocked.Read(ref _gaps);

    private readonly object _gate = new();
    private readonly List<Path> _paths = new(2);
    private readonly Channel<byte[]> _inbound = Channel.CreateBounded<byte[]>(32);
    private readonly Dictionary<long, byte[]> _waiting = new();
    private int _pendingInputBytes;
    private long _gapId;
    private TaskCompletionSource? _pendingWrite;
    private long _sent, _received;
    private bool _started;
    private ReadOnlyMemory<byte> _current;
    private string? _ticket;
    private long _expires;
    private long _nextTicket;
    private volatile WebSocketState _state = WebSocketState.Open;
    private WebSocketCloseStatus? _status;
    private string? _reason;
    internal Func<bool>? CanJoin { get; set; }
    internal bool IsPaired { get { lock (_gate) return _paths.Count == 2; } }

    public override WebSocketState State => _state;
    public override WebSocketCloseStatus? CloseStatus => _status;
    public override string? CloseStatusDescription => _reason;
    public override string? SubProtocol => null;

    private readonly record struct Outbound(byte[] Bytes, TaskCompletionSource? Written);

    private sealed class Path(WebSocket socket)
    {
        internal readonly WebSocket Socket = socket;
        internal readonly Channel<Outbound> Writes = Channel.CreateBounded<Outbound>(64);
        internal int PendingBytes;
        internal long NextProbe;
        internal bool Queue(byte[] frame, TaskCompletionSource? written = null)
        {
            // 允许单条大消息，慢线路不能无限持有未发送快照。
            if (Volatile.Read(ref PendingBytes) > 1_048_576) return false;
            Interlocked.Add(ref PendingBytes, frame.Length);
            return Writes.Writer.TryWrite(new(frame, written));
        }
    }

    internal DualPathSocket(WebSocket primary, CancellationToken aborted)
    {
        var path = new Path(primary);
        _paths.Add(path);
        _ = RunPathAsync(path, aborted);
    }

    // 仅通过加密连接内的第一帧传一次性凭证，不放进 URL、浏览器存储、协议日志或诊断字段。
    internal static async Task JoinAsync(WebSocket socket, CancellationToken aborted)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(aborted);
        timeout.CancelAfter(TimeSpan.FromSeconds(8));
        try
        {
            var bytes = await ReadFrameAsync(socket, 64, timeout.Token);
            if (bytes?.Length != 64) return;
            var ticket = Encoding.ASCII.GetString(bytes);
            if (!Tickets.TryRemove(ticket, out var owner)) return;
            var path = new Path(socket);
            lock (owner._gate)
            {
                if (owner._ticket != ticket || owner._expires <= Environment.TickCount64
                    || owner.State != WebSocketState.Open || owner._paths.Count != 1
                    || owner.CanJoin?.Invoke() != true) return;
                owner._ticket = null;
                path.Queue("@linked"u8.ToArray());
                owner._paths.Add(path);
                Interlocked.Increment(ref _paired);
                Interlocked.Increment(ref _joined);
            }
            timeout.CancelAfter(Timeout.Infinite);
            await owner.RunPathAsync(path, aborted);
        }
        catch (Exception ex) when (ex is OperationCanceledException or WebSocketException or IOException) { }
        finally { socket.Abort(); }
    }

    private void ForgetTicket()
    {
        if (_ticket != null) Tickets.TryRemove(_ticket, out _);
        _ticket = null;
    }

    private void Offer(Path path)
    {
        var now = Environment.TickCount64;
        if (now < _nextTicket || CanJoin?.Invoke() != true) return;
        _nextTicket = now + 1_000;
        // 客户端已丢弃另一条半开线路时，关闭帧可能永远到不了。只保留发来请求的活跃线路。
        if (_paths.Count == 2) Remove(_paths[0] == path ? _paths[1] : _paths[0]);
        ForgetTicket();
        _ticket = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        _expires = now + 15_000;
        Tickets[_ticket] = this;
        path.Queue(Encoding.ASCII.GetBytes("@ticket " + _ticket));
    }

    private async Task RunPathAsync(Path path, CancellationToken aborted)
    {
        using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(aborted);
        var writer = WriteLoopAsync(path, lifetime.Token);
        try
        {
            while (State == WebSocketState.Open)
            {
                var frame = await ReadFrameAsync(path.Socket, MaxBody + 18, lifetime.Token);
                if (frame is null) break;
                lock (_gate)
                {
                    if (!_paths.Contains(path) || State != WebSocketState.Open) break;
                    if (frame.AsSpan().SequenceEqual("@offer"u8)) Offer(path);
                    else if (frame.AsSpan().StartsWith("@probe "u8))
                    {
                        // 只允许固定格式的小包，按线路限频。不能占用游戏序号或广播到另一条路。
                        var now = Environment.TickCount64;
                        if (_started && now >= path.NextProbe && frame.Length is > 7 and <= 40
                            && !frame.AsSpan(7).ContainsAnyExcept("0123456789-"u8))
                        {
                            path.NextProbe = now + 1_000;
                            path.Queue(frame);
                        }
                    }
                    else if (!Accept(frame)) { Abort(); break; }
                }
            }
        }
        catch (Exception ex) when (ex is OperationCanceledException or WebSocketException or IOException or ObjectDisposedException) { }
        finally
        {
            lock (_gate) Remove(path);
            lifetime.Cancel();
            await writer;
        }
    }

    private async Task WriteLoopAsync(Path path, CancellationToken token)
    {
        try
        {
            await foreach (var frame in path.Writes.Reader.ReadAllAsync(token))
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                timeout.CancelAfter(TimeSpan.FromSeconds(5));
                await path.Socket.SendAsync(frame.Bytes.AsMemory(), WebSocketMessageType.Text, true, timeout.Token);
                Interlocked.Add(ref path.PendingBytes, -frame.Bytes.Length);
                frame.Written?.TrySetResult();
            }
            if (_state == WebSocketState.CloseSent)
                await path.Socket.CloseOutputAsync(_status!.Value, _reason, token);
        }
        catch (Exception ex) when (ex is OperationCanceledException or WebSocketException or IOException or ObjectDisposedException)
        {
            lock (_gate) Remove(path);
        }
    }

    private void Remove(Path path)
    {
        if (!_paths.Remove(path)) return;
        if (_paths.Count == 1)
        {
            Interlocked.Decrement(ref _paired);
            if (_state == WebSocketState.Open) Interlocked.Increment(ref _survived);
        }
        else
        {
            ForgetTicket();
            _pendingWrite?.TrySetCanceled();
            _status ??= path.Socket.CloseStatus;
            _reason ??= path.Socket.CloseStatusDescription;
            if (_state != WebSocketState.Aborted) _state = WebSocketState.Closed;
            _inbound.Writer.TryComplete();
        }
        path.Writes.Writer.TryComplete();
        path.Socket.Abort();
    }

    private static async Task<byte[]?> ReadFrameAsync(WebSocket socket, int limit, CancellationToken token)
    {
        var buffer = new ArrayBufferWriter<byte>(Math.Min(512, limit + 1));
        while (true)
        {
            var size = Math.Min(8192, limit + 1 - buffer.WrittenCount);
            var part = await socket.ReceiveAsync(buffer.GetMemory(size)[..size], token);
            if (part.MessageType != WebSocketMessageType.Text) return null;
            buffer.Advance(part.Count);
            if (buffer.WrittenCount > limit) return null;
            if (part.EndOfMessage) return buffer.WrittenSpan.ToArray();
        }
    }

    private bool Accept(byte[] frame)
    {
        // 客户端在确认新服务器能力前只发送普通握手，旧服务器仍能读懂。
        if (!_started)
        {
            _started = true;
            Interlocked.Add(ref _pendingInputBytes, frame.Length);
            return frame.Length <= MaxBody && _inbound.Writer.TryWrite(frame);
        }
        int prefix = Array.IndexOf(frame, (byte)'\n');
        if (prefix is < 1 or > 16 || frame.Length - prefix - 1 > MaxBody
            || !Utf8Parser.TryParse(frame.AsSpan(0, prefix), out long id, out int read)
            || read != prefix || id <= 0 || id > _received + MaxGap) return false;
        if (id <= _received || _waiting.ContainsKey(id))
        {
            Interlocked.Increment(ref _duplicates);
            return true;
        }
        // 限制乱序缓存和入站队列的总字节数，避免长消息占满每一个队列位置。
        if (Interlocked.Add(ref _pendingInputBytes, frame.Length - prefix - 1) > 2_097_152) return false;
        // 新线路刚加入时，可能抢在旧线路最后几个单发包之前到达。
        _waiting.Add(id, frame[(prefix + 1)..]);
        while (_waiting.Remove(_received + 1, out var body))
        {
            if (!_inbound.Writer.TryWrite(body)) return false;
            _received++;
        }
        if (_waiting.Count == 0) _gapId = 0;
        else if (_gapId == 0) _ = CheckGapAsync(_gapId = _received + 1);
        return true;
    }

    private async Task CheckGapAsync(long id)
    {
        await Task.Delay(3000);
        lock (_gate)
        {
            if (State != WebSocketState.Open || _gapId != id) return;
            Interlocked.Increment(ref _gaps);
            Abort();
        }
    }

    public override async ValueTask<ValueWebSocketReceiveResult> ReceiveAsync(Memory<byte> buffer, CancellationToken token)
    {
        if (_current.IsEmpty)
        {
            if (!await _inbound.Reader.WaitToReadAsync(token) || !_inbound.Reader.TryRead(out var body))
                return new(0, WebSocketMessageType.Close, true);
            Interlocked.Add(ref _pendingInputBytes, -body.Length);
            _current = body;
        }
        var count = Math.Min(buffer.Length, _current.Length);
        _current[..count].CopyTo(buffer);
        _current = _current[count..];
        return new(count, WebSocketMessageType.Text, _current.IsEmpty);
    }

    public override async Task<WebSocketReceiveResult> ReceiveAsync(ArraySegment<byte> buffer, CancellationToken token)
    {
        var result = await ReceiveAsync(buffer.AsMemory(), token);
        return new(result.Count, result.MessageType, result.EndOfMessage);
    }

    public override ValueTask SendAsync(ReadOnlyMemory<byte> buffer, WebSocketMessageType type, bool end, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        if (!end || type != WebSocketMessageType.Text) throw new NotSupportedException("仅允许完整游戏消息");
        lock (_gate)
        {
            if (State != WebSocketState.Open) throw new WebSocketException(WebSocketError.InvalidState);
            var header = Encoding.ASCII.GetBytes((++_sent).ToString(System.Globalization.CultureInfo.InvariantCulture) + "\n");
            var frame = new byte[header.Length + buffer.Length];
            header.CopyTo(frame, 0);
            buffer.CopyTo(frame.AsMemory(header.Length));
            // 等任一路真正写出后再提交快照基线，保留上层发送限时与背压，慢副本独立追赶。
            var written = _pendingWrite = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            foreach (var path in _paths.ToArray())
                if (!path.Queue(frame, written)) Remove(path);
            if (_paths.Count == 0) throw new WebSocketException(WebSocketError.ConnectionClosedPrematurely);
            return new ValueTask(written.Task.WaitAsync(token));
        }
    }

    public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType type, bool end, CancellationToken token)
        => SendAsync(buffer.AsMemory(), type, end, token).AsTask();

    public override Task CloseOutputAsync(WebSocketCloseStatus status, string? reason, CancellationToken token)
    {
        lock (_gate)
        {
            if (State != WebSocketState.Open) return Task.CompletedTask;
            _status = status;
            _reason = reason;
            _state = WebSocketState.CloseSent;
            foreach (var path in _paths) path.Writes.Writer.TryComplete();
        }
        return Task.CompletedTask;
    }

    public override Task CloseAsync(WebSocketCloseStatus status, string? reason, CancellationToken token)
        => CloseOutputAsync(status, reason, token);

    public override void Abort()
    {
        lock (_gate)
        {
            if (_state == WebSocketState.Closed) return;
            _state = WebSocketState.Aborted;
            foreach (var path in _paths.ToArray()) Remove(path);
        }
    }

    public override void Dispose() => Abort();
}
