using System.Text.Json;
using GrandUMI;
using Xunit;

namespace GrandUMIServer.Tests;

public sealed class DisconnectDiagnosticsTests
{
    [Fact]
    public void 断前双路只记录白名单线路和有界数字()
    {
        var msg = Report();
        msg["disconnectPaired"] = JsonSerializer.SerializeToElement(true);
        msg["disconnectPaths"] = JsonSerializer.SerializeToElement(new object[]
        {
            new { route = "direct", rttMs = 38, silentMs = 10001, misses = 3, recoveries = 1, open = true },
            new { route = "proxy", rttMs = 9999999, silentMs = -4, misses = "伪造", recoveries = 2 }
        });
        var report = WebSocketBridge.TakeDisconnectReport(new WsSession { Account = "测试" }, msg);
        Assert.Contains("断前双路=True", report);
        Assert.Contains("直连[打开=True,往返=38ms,静默=10001ms,未回=3,恢复=1]", report);
        Assert.Contains("代理[打开=False,往返=600000ms,静默=0ms,未回=-1,恢复=2]", report);
        Assert.DoesNotContain("伪造", report);
        msg["paths"] = JsonSerializer.SerializeToElement(new object[] { new { route = "伪造" }, 3 });
        Assert.Empty(WebSocketBridge.ReadPathMetrics(msg, "paths", true));
    }
    private static Dictionary<string, JsonElement> Report() =>
        JsonSerializer.Deserialize<Dictionary<string, JsonElement>>("""
        {
          "account": "伪造身份", "disconnectReason": "心跳超时", "disconnectCode": 4000,
          "disconnectHost": "direct.grand-umi.com", "endpointHost": "grand-umi.com",
          "foreground": true, "offline": false, "retryFailures": 2, "recoveryMs": 5010,
          "lastDisconnectReason": "不可写入的原始文本"
        }
        """)!;

    [Fact]
    public void 未重连也可从关闭帧识别固定原因_不接收任意文本()
    {
        Assert.Equal("心跳发送失败", WebSocketBridge.KnownDisconnectReason("心跳发送失败"));
        Assert.Equal("主动断开", WebSocketBridge.KnownDisconnectReason("主动断开"));
        Assert.Equal("备用线路先完成握手", WebSocketBridge.KnownDisconnectReason("备用线路先完成握手"));
        Assert.Null(WebSocketBridge.KnownDisconnectReason(null));
        Assert.Null(WebSocketBridge.KnownDisconnectReason("心跳超时\n恶意内容"));
    }

    [Fact]
    public void 登录前不记名_登录后只记录一次且采用会话账号()
    {
        var s = new WsSession();
        var msg = Report();
        Assert.Null(WebSocketBridge.TakeDisconnectReport(s, msg));
        s.Account = "测试玩家";
        var log = WebSocketBridge.TakeDisconnectReport(s, msg);
        Assert.Contains("测试玩家", log);
        Assert.Contains("心跳超时", log);
        Assert.Contains("关闭码=4000", log);
        Assert.Contains("direct.grand-umi.com→grand-umi.com", log);
        Assert.Contains("页面=前台 浏览器=未提示离线 重试失败=2 恢复耗时=5010ms", log);
        Assert.DoesNotContain("伪造身份", log);
        Assert.DoesNotContain("原始文本", log);
        Assert.Null(WebSocketBridge.TakeDisconnectReport(s, msg));
    }

    [Fact]
    public void 拒绝自由文本及非法关闭码_限制未知线路和异常数值()
    {
        var s = new WsSession { Account = "测试玩家" };
        var msg = Report();
        msg["disconnectReason"] = JsonSerializer.SerializeToElement("心跳超时\n伪造日志");
        Assert.Null(WebSocketBridge.TakeDisconnectReport(s, msg));
        msg["disconnectReason"] = JsonSerializer.SerializeToElement("连接关闭");
        msg["disconnectCode"] = JsonSerializer.SerializeToElement(5000);
        Assert.Null(WebSocketBridge.TakeDisconnectReport(s, msg));
        msg["disconnectCode"] = JsonSerializer.SerializeToElement(1006);
        msg["disconnectHost"] = JsonSerializer.SerializeToElement("未知线路?token=敏感");
        msg["retryFailures"] = JsonSerializer.SerializeToElement(-8);
        msg["recoveryMs"] = JsonSerializer.SerializeToElement(int.MaxValue);
        var log = WebSocketBridge.TakeDisconnectReport(s, msg);
        Assert.Contains("连接关闭 关闭码=1006 线路=other→grand-umi.com", log);
        Assert.DoesNotContain("敏感", log);
        Assert.Contains("重试失败=0 恢复耗时=86400000ms", log);
    }
}
