using System.Net;
using System.Net.Sockets;
using GrandUMI;

namespace GrandUmi.Admin;

internal sealed class AdminMaintenance(AdminGameClient game)
{
    private const string ControlUrl = "http://localhost/internal/admin/maintenance";

    internal async Task<IResult> Read(CancellationToken cancellationToken)
    {
        try
        {
            using var client = game.Open();
            if (client is null) return Results.Ok(new { available = false });
            using var response = await client.GetAsync(ControlUrl, cancellationToken);
            if (response.IsSuccessStatusCode)
            {
                var state = await response.Content.ReadFromJsonAsync<State>(cancellationToken);
                if (state is not null) return Results.Ok(new { available = true, state });
            }
        }
        catch (HttpRequestException) { }
        catch (IOException) { }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) { }
        return Results.Ok(new { available = false });
    }

    internal async Task<IResult> Write(string actor, Change command, CancellationToken cancellationToken)
    {
        if (!AdministratorPolicy.IsAuthorized(actor)) return Results.StatusCode(403);
        if (command.Enabled is not { } enabled || command.ExpectedEnabled is not { } expected ||
            enabled == expected || !Guid.TryParse(command.RequestId, out _) || string.IsNullOrWhiteSpace(command.NodeId))
            return Results.BadRequest(new { error = "维护请求无效，请重新采样后再操作。" });

        try
        {
            using var client = game.Open();
            if (client is null)
                return Results.Json(new { error = "游戏服务维护通道尚未接通。" }, statusCode: 503);
            using var response = await client.PostAsJsonAsync(ControlUrl, new
            {
                actor, enabled, expectedEnabled = expected, command.RequestId, command.NodeId,
            }, cancellationToken);
            if (response.StatusCode == HttpStatusCode.Conflict)
                return Results.Conflict(new { error = "维护状态或活动节点已变化，请核对最新状态后再操作。" });
            if (response.IsSuccessStatusCode)
                return Results.Ok(await response.Content.ReadFromJsonAsync<State>(cancellationToken));
        }
        catch (HttpRequestException) { }
        catch (IOException) { }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) { }
        return Results.Json(new { error = "未收到维护操作确认，请查看当前状态。" }, statusCode: 503);
    }

    internal sealed record Change(bool? Enabled, bool? ExpectedEnabled, string? NodeId, string? RequestId);
    private sealed record State(bool Enabled, int ActiveRoomCount, DateTimeOffset? StartedAt, string NodeId);
}

internal sealed class AdminGameClient(AdminData data)
{
    private readonly string? connectedSocket = Environment.GetEnvironmentVariable("GRANDUMI_ADMIN_GAME_SOCKET");

    internal async Task<IResult> ForwardJson(Func<HttpClient, Task<HttpResponseMessage>> send, string unavailable,
        CancellationToken cancellationToken)
    {
        try
        {
            using var client = Open();
            if (client is not null)
            {
                using var response = await send(client);
                if (response.Content.Headers.ContentType?.MediaType == "application/json")
                {
                    var payload = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>(cancellationToken);
                    return Results.Json(payload, statusCode: (int)response.StatusCode);
                }
            }
        }
        catch (HttpRequestException) { }
        catch (IOException) { }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) { }
        return Results.Json(new { error = unavailable }, statusCode: 503);
    }

    internal HttpClient? Open()
    {
        if (data.Demo) return null;
        var path = connectedSocket;
        if (data.Production)
        {
            var slot = File.ReadAllText("/var/lib/grandumi-ha/active-slot").Trim();
            path = slot is "a" or "b" ? $"/run/grandumi-game-{slot}/admin.sock" : null;
        }
        if (path is null) return null;

        var endpoint = new UnixDomainSocketEndPoint(path);
        return new HttpClient(new SocketsHttpHandler
        {
            UseProxy = false,
            AllowAutoRedirect = false,
            ConnectCallback = async (_, cancellationToken) =>
            {
                var socket = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
                try
                {
                    await socket.ConnectAsync(endpoint, cancellationToken);
                    return new NetworkStream(socket, ownsSocket: true);
                }
                catch
                {
                    socket.Dispose();
                    throw;
                }
            },
        }) { Timeout = TimeSpan.FromSeconds(8) };
    }

}
