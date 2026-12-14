using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Xunit;

namespace GrandUMI.Tests;

public class WebSocketConcurrencyTests
{
    [Fact]
    public void 共享同一视角与实际基线时并发编码一次_跳帧或切换权限仍能重建()
    {
        object Frame(int tick, string[] hand) => new
        {
            proto = "MsgGameState", tick, lastAction = "EndTurn",
            my = new { hand, life = 5 }, opponent = new { life = 4 }, board = new string('x', 2048),
        };
        var visible = SnapshotWireCodec.Encode(Frame(8, ["private-card"]), true, null, -1, 0);
        var hidden = SnapshotWireCodec.Encode(Frame(8, []), true, null, -1, 0);
        var skipped = SnapshotWireCodec.Encode(Frame(5, []), true, null, -1, 0);
        var current = Frame(9, []);
        var replies = new SnapshotWireCodec.EncodedPayload[256];
        Parallel.For(0, replies.Length, i => replies[i] =
            SnapshotWireCodec.Encode(current, true, hidden.NewBaseline, 8, i % 32));
        for (int i = 0; i < replies.Length; i++)
        {
            Assert.True(replies[i].IsDelta);
            Assert.Same(replies[0].Bytes, replies[i].Bytes);
            Assert.Equal(i % 32 + 1, replies[i].DeltasSinceFull);
        }

        foreach (var prior in new[] { visible, skipped, hidden })
        {
            var next = SnapshotWireCodec.Encode(current, true, prior.NewBaseline, prior.Tick, 1);
            var delta = JsonElement.Parse(next.Bytes);
            Assert.Equal(prior.Tick, delta.GetProperty("baseTick").GetInt32());
            Assert.DoesNotContain("private-card", delta.ToString());
            var rebuilt = SnapshotWireCodec.ApplyDelta(prior.NewBaseline!.Value, delta);
            Assert.True(JsonElement.DeepEquals(JsonSerializer.SerializeToElement(current), rebuilt));
        }
        Assert.False(SnapshotWireCodec.Encode(current, true, hidden.NewBaseline, 8, 32).IsDelta);
        Assert.False(SnapshotWireCodec.Encode(current, false, hidden.NewBaseline, 8, 0).IsDelta);
    }

    [Fact]
    public async Task 固定与兼容格式心跳共用限流且不能跨越控制消息()
    {
        var session = new WsSession();
        var replies = new List<JsonElement>();
        session.StartSender(message =>
        {
            replies.Add(JsonSerializer.SerializeToElement(message.Data));
            return Task.CompletedTask;
        });
        WebSocketBridge.Route(session, """{"proto":"MsgPing","id":"a\"b"}"""u8);
        WebSocketBridge.Route(session, """{"proto":"MsgSecret","supportsStateDelta":true}"""u8);
        WebSocketBridge.Route(session, """{"proto":"MsgPing","id":"被覆盖","id":"最后"}"""u8);
        WebSocketBridge.Route(session, """{"proto":"MsgPing","id":"忽略","proto":"MsgSecret"}"""u8);
        WebSocketBridge.Route(session, """{"proto":"MsgPing","id":"损坏"} 后缀"""u8);
        for (var i = 0; i < 6; i++)
            WebSocketBridge.Route(session, """{ "id":"旧版", "proto":"MsgPing" }"""u8);
        await session.StopSenderAsync();

        Assert.Equal(8, replies.Count);
        Assert.Equal("a\"b", replies[0].GetProperty("id").GetString());
        Assert.True(replies[1].GetProperty("stateDeltaEnabled").GetBoolean());
        Assert.Equal("最后", replies[2].GetProperty("id").GetString());
        Assert.False(replies[3].GetProperty("stateDeltaEnabled").GetBoolean());
        Assert.All(replies.Skip(4), item => Assert.Equal("旧版", item.GetProperty("id").GetString()));
    }

    [Theory]
    [InlineData(256)]
    [InlineData(4097)]
    [InlineData(524288)]
    [InlineData(524289)]
    public async Task 分片跨越中文字符与缓冲边界_只拒绝超限消息(int size)
    {
        var body = Encoding.UTF8.GetBytes("""{"proto":"MsgPing","id":"中文"}""");
        var payload = new byte[size];
        Array.Fill(payload, (byte)' ');
        body.CopyTo(payload, 0);
        var split = Array.IndexOf(payload, (byte)0xe4) + 1;
        using var socket = new FragmentSocket(
            (payload.AsMemory(0, split), false),
            (payload.AsMemory(split), false),
            (Memory<byte>.Empty, true),
            ("""{"proto":"MsgPing","id":"下一条"}"""u8.ToArray(), true));
        var session = new WsSession { Socket = socket };
        var received = new List<string?>();
        session.StartSender(message =>
        {
            received.Add(JsonSerializer.SerializeToElement(message.Data).GetProperty("id").GetString());
            return Task.CompletedTask;
        });
        await WebSocketBridge.ReceiveLoop(session, CancellationToken.None);
        await session.StopSenderAsync();
        if (size > 524288)
        {
            Assert.Equal(WebSocketCloseStatus.MessageTooBig, socket.CloseStatus);
            Assert.Empty(received);
        }
        else
        {
            Assert.Equal(WebSocketCloseStatus.NormalClosure, socket.CloseStatus);
            Assert.Equal(new[] { "中文", "下一条" }, received);
        }
    }

    private sealed class FragmentSocket(params (Memory<byte> Body, bool End)[] parts) : WebSocket
    {
        private int _part;
        private WebSocketCloseStatus? _status;
        public override WebSocketCloseStatus? CloseStatus => _status;
        public override string? CloseStatusDescription => null;
        public override WebSocketState State => _status is null ? WebSocketState.Open : WebSocketState.Closed;
        public override string? SubProtocol => null;
        public override void Abort() => _status = WebSocketCloseStatus.EndpointUnavailable;
        public override void Dispose() { }
        public override Task CloseAsync(WebSocketCloseStatus status, string? reason, CancellationToken ct)
        {
            _status = status;
            return Task.CompletedTask;
        }
        public override Task CloseOutputAsync(WebSocketCloseStatus status, string? reason, CancellationToken ct)
            => CloseAsync(status, reason, ct);
        public override Task<WebSocketReceiveResult> ReceiveAsync(ArraySegment<byte> buffer, CancellationToken ct)
            => throw new NotSupportedException();
        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType type, bool end, CancellationToken ct)
            => throw new NotSupportedException();
        public override ValueTask<ValueWebSocketReceiveResult> ReceiveAsync(Memory<byte> buffer, CancellationToken ct)
        {
            if (_part == parts.Length)
                return ValueTask.FromResult(new ValueWebSocketReceiveResult(0, WebSocketMessageType.Close, true));
            ref var part = ref parts[_part];
            var count = Math.Min(buffer.Length, part.Body.Length);
            part.Body[..count].CopyTo(buffer);
            part.Body = part.Body[count..];
            if (part.Body.IsEmpty) _part++;
            return ValueTask.FromResult(new ValueWebSocketReceiveResult(count, WebSocketMessageType.Text,
                part.Body.IsEmpty && part.End));
        }
    }
}
