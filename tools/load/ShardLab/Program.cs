using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Hosting;
using ShardLab;

if (args is ["worker", var listenPort, var shard])
{
    RoomProcess.Run(listenPort, shard);
    return;
}

if (args is ["check"])
{
    PlacementChecks.Run();
    return;
}

if (args.Length != 3 || !int.TryParse(args[0], out var port) || port is < 1024 or > 65527
    || !int.TryParse(args[1], out var count) || count is < 1 or > 8
    || !int.TryParse(args[2], out var accounts) || accounts is < 1 or > 2000)
{
    Console.Error.WriteLine("用法：ShardLab <网关端口> <房间进程数 1–8> <预置虚拟账号数 1–2000> 或 ShardLab check");
    Environment.ExitCode = 2;
    return;
}

var builder = WebApplication.CreateSlimBuilder();
builder.Logging.ClearProviders();
builder.WebHost.ConfigureKestrel(options =>
{
    options.Listen(IPAddress.Loopback, port);
    options.Limits.MaxConcurrentUpgradedConnections = 100000;
    options.Limits.MaxConcurrentConnections = 1024;
    options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(10);
});
await using var app = builder.Build();
using var lab = new Lab(port, count, accounts);
await lab.Start(app.Lifetime.ApplicationStopping);
app.UseWebSockets();
app.MapGet("/ready", () => lab.Workers.All(w => w.Ready) ? Results.Ok() : Results.StatusCode(503));
app.MapGet("/metrics", async (CancellationToken ct) => Results.Text(await lab.Metrics(ct)));
app.MapGet("/lab", () => Results.Json(new
{
    protocol = "grandumi-shard-lab-v1",
    workers = lab.Workers.Select(w => new { shard = w.Index, ready = w.Ready, pid = w.Process.Id }),
    loads = lab.Map.Snapshot().Loads
}));
app.Map("/ws", async (HttpContext context) =>
{
    if (!context.WebSockets.IsWebSocketRequest || context.Request.Headers.ContainsKey("Origin"))
    {
        context.Response.StatusCode = 400;
        return;
    }
    if (lab.Workers.All(w => !w.Ready))
    {
        context.Response.StatusCode = 503;
        return;
    }
    using var socket = await context.WebSockets.AcceptWebSocketAsync();
    await new Peer(lab, socket).Run(context.RequestAborted);
});

await app.StartAsync();
Console.WriteLine($"实验就绪 127.0.0.1:{port}，房间进程 {count} 个，数据目录 {lab.Root}");
var monitoring = lab.Monitor(app.Lifetime.ApplicationStopping);
await app.WaitForShutdownAsync();
await monitoring;
