namespace GrandUmi.Admin;

internal sealed class AdminTitles(AdminGameClient game)
{
    private const string Endpoint = "http://localhost/internal/admin/titles";

    internal Task<IResult> Read(string? account, CancellationToken cancellationToken) =>
        Forward(client => client.GetAsync(Endpoint + "?account=" + Uri.EscapeDataString(account ?? ""), cancellationToken), cancellationToken);

    internal Task<IResult> Write(string actor, Grant command, CancellationToken cancellationToken) =>
        Forward(client => client.PostAsJsonAsync(Endpoint, new
        {
            actor, command.Account, command.Title, command.PreviousTitle, command.RequestId,
        }, cancellationToken), cancellationToken);

    private async Task<IResult> Forward(Func<HttpClient, Task<HttpResponseMessage>> send, CancellationToken cancellationToken)
    {
        try
        {
            using var client = game.Open();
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
        return Results.Json(new { error = "暂未收到称号服务确认，请刷新玩家详情后核对。" }, statusCode: 503);
    }

    internal sealed record Grant(string? Account, string? Title, string? PreviousTitle, string? RequestId);
}
