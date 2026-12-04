using GrandUMI.Game.Ranked;
using GrandUMI.Persistence;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace GrandUMI;

internal static class AdminTitleEndpoints
{
    private const string Path = "/internal/admin/titles";

    internal static void Map(WebApplication app, SharedAccountDatabase accounts)
    {
        app.MapGet(Path, (HttpContext context, string? account) =>
        {
            if (MaintenanceControlEndpoints.CheckConnection(context) is { } denied) return denied;
            if (FindAccount(accounts, account) is not { } target)
                return Results.NotFound(new { error = "找不到该玩家账号。" });
            return Results.Ok(RankedStore.Default.GetAdminTitleState(target));
        });
        app.MapPost(Path, (HttpContext context, Grant request) =>
        {
            if (MaintenanceControlEndpoints.CheckConnection(context) is { } denied) return denied;
            if (!AdministratorPolicy.IsAuthorized(request.Actor)) return Results.StatusCode(403);
            if (string.IsNullOrWhiteSpace(request.Title) || !Guid.TryParse(request.RequestId, out var id))
                return Results.BadRequest(new { error = "称号或请求编号无效。" });
            if (FindAccount(accounts, request.Account) is not { } target)
                return Results.NotFound(new { error = "找不到该玩家账号。" });
            try
            {
                WebSocketBridge.GrantSeasonTitle(request.Actor!, target, request.Title, request.PreviousTitle, id.ToString("D"));
                return Results.Ok(RankedStore.Default.GetAdminTitleState(target));
            }
            catch (SeasonTitleValidationException ex)
            {
                return Results.Conflict(new { error = ex.Message });
            }
        });
    }

    private static string? FindAccount(SharedAccountDatabase accounts, string? account)
    {
        if (string.IsNullOrWhiteSpace(account) || account.Length > 80) return null;
        using var connection = accounts.OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT account FROM shared_accounts WHERE account_key=$key;";
        command.Parameters.AddWithValue("$key", account.Trim().ToUpperInvariant());
        return command.ExecuteScalar() as string;
    }

    private sealed record Grant(string? Actor, string? Account, string? Title, string? PreviousTitle, string? RequestId);
}
