using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using Xunit;

namespace GrandUMI.Tests;

public sealed class DualPathSocketTests
{
    private static async Task<(WebSocket Server, WebSocket Client)> OpenAsync()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var client = new TcpClient();
        var connect = client.ConnectAsync((IPEndPoint)listener.LocalEndpoint);
        var server = await listener.AcceptTcpClientAsync();
        await connect;
        return (WebSocket.CreateFromStream(server.GetStream(), true, null, Timeout.InfiniteTimeSpan),
            WebSocket.CreateFromStream(client.GetStream(), false, null, Timeout.InfiniteTimeSpan));
    }

    private static async Task Send(WebSocket socket, string text)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        await socket.SendAsync(Encoding.UTF8.GetBytes(text).AsMemory(), WebSocketMessageType.Text, true, timeout.Token);
    }

    private static async Task<string?> Read(WebSocket socket)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var buffer = new byte[32];
        using var body = new MemoryStream();
        while (true)
        {
            var part = await socket.ReceiveAsync(buffer.AsMemory(), timeout.Token);
            if (part.MessageType == WebSocketMessageType.Close) return null;
            body.Write(buffer, 0, part.Count);
            if (part.EndOfMessage) return Encoding.UTF8.GetString(body.ToArray());
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 双线只交付一次_单边中断不触发重登_最后一路断开才结束(bool losePrimary)
    {
        var (server, first) = await OpenAsync();
        var (secondary, second) = await OpenAsync();
        using var primaryAbort = new CancellationTokenSource();
        using var backupAbort = new CancellationTokenSource();
        using var link = new DualPathSocket(server, primaryAbort.Token) { CanJoin = () => true };
        using var a = first;
        using var b = second;
        await Send(a, "握手");
        Assert.Equal("握手", await Read(link));
        await Send(a, "@offer");
        var ticket = await Read(a);
        Assert.StartsWith("@ticket ", ticket);
        var attached = DualPathSocket.JoinAsync(secondary, backupAbort.Token);
        await Send(b, ticket![8..]);
        Assert.Equal("@linked", await Read(b));
        var (invalid, third) = await OpenAsync();
        using var rejected = third;
        await Send(third, ticket[8..]);
        await DualPathSocket.JoinAsync(invalid, CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(2));
        Assert.NotEqual(WebSocketState.Open, invalid.State);

        await Send(b, "@probe 2-8");
        Assert.Equal("@probe 2-8", await Read(b));
        await Send(b, "@probe 2-9");
        await Send(a, "@probe 非法内容");
        await Send(a, "@probe 2-8");
        Assert.Equal("@probe 2-8", await Read(a));
        await Send(b, "2\n后到的请求");
        await Send(a, "1\n发动效果");
        Assert.Equal("发动效果", await Read(link));
        await Send(b, "1\n发动效果");
        await Send(a, "2\n后到的请求");
        Assert.Equal("后到的请求", await Read(link));
        string payload = new('牌', 4096);
        await Send(link, payload);
        Assert.Equal("1\n" + payload, await Read(b));
        Assert.Equal("1\n" + payload, await Read(a));

        var survivor = losePrimary ? b : a;
        if (losePrimary) primaryAbort.Cancel();
        else backupAbort.Cancel();
        await Send(survivor, "3\n结束回合");
        Assert.Equal("结束回合", await Read(link));
        Assert.Equal(WebSocketState.Open, link.State);
        await Send(link, "操作确认");
        Assert.Equal("2\n操作确认", await Read(survivor));
        survivor.Abort();
        Assert.Null(await Read(link));
        await attached.WaitAsync(TimeSpan.FromSeconds(5));
        Assert.Equal(WebSocketState.Closed, link.State);
    }

    [Fact]
    public async Task 申请和接入均须有权限_票据禁止跨会话复用()
    {
        var (server, socket) = await OpenAsync();
        using var client = socket;
        bool allowed = false;
        using var link = new DualPathSocket(server, CancellationToken.None) { CanJoin = () => allowed };
        await Send(client, "握手");
        await Send(client, "@offer");
        await Send(client, "1\n状态请求");
        Assert.Equal("握手", await Read(link));
        Assert.Equal("状态请求", await Read(link));
        await Send(link, "确认");
        Assert.Equal("1\n确认", await Read(client));
        allowed = true;
        await Send(client, "@offer");
        var token = (await Read(client))![8..];
        allowed = false;
        var (secondary, peer) = await OpenAsync();
        using var other = peer;
        await Send(peer, token);
        await DualPathSocket.JoinAsync(secondary, CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(2));
        Assert.NotEqual(WebSocketState.Open, secondary.State);
        await Send(client, "2\n继续对局");
        Assert.Equal("继续对局", await Read(link));
    }

    [Fact]
    public async Task 序号断档不能越过未收到的指令()
    {
        var (server, socket) = await OpenAsync();
        using var client = socket;
        using var link = new DualPathSocket(server, CancellationToken.None);
        await Send(client, "握手");
        Assert.Equal("握手", await Read(link));
        await Send(client, "2\n禁止提前执行");
        await Send(client, "4\n仍有缺包");
        await Send(client, "1\n首包");
        Assert.Equal("首包", await Read(link));
        Assert.Equal("禁止提前执行", await Read(link));
        Assert.Null(await Read(link));
        Assert.Equal(WebSocketState.Aborted, link.State);
    }
}
