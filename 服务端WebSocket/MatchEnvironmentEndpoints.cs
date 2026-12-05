using GrandUMI.Diagnostics;
using GrandUMI.Effects.Rules;
using GrandUMI.Game.Validation;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace GrandUMI;

internal static class MatchEnvironmentEndpoints
{
    private const string Path = "/internal/admin/match-environment";

    internal static void Map(WebApplication app)
    {
        app.MapGet(Path, (HttpContext context) => MaintenanceControlEndpoints.CheckConnection(context) ?? State());
        app.MapPost(Path, (HttpContext context, Change input) =>
        {
            if (MaintenanceControlEndpoints.CheckConnection(context) is { } denial) return denial;
            if (!AdministratorPolicy.IsAuthorized(input.Actor)) return Results.StatusCode(403);
            if (input.NodeId != BuildInfo.NodeId)
                return Results.Conflict(new { error = "游戏活动节点已变化，请刷新后核对。" });
            if (!Guid.TryParse(input.RequestId, out var requestId) || input.ExpectedRevision is not >= 0 ||
                input.Queue is null || !MatchEnvironmentStore.Shared.Current.Queues.ContainsKey(input.Queue))
                return Results.BadRequest(new { error = "匹配队列或环境版本无效。" });
            try
            {
                var rules = CardRulesetManager.Current;
                var environment = MatchEnvironmentStore.Validate(input.Name, input.AllowedSets, input.BannedCards, rules);
                var published = WebSocketBridge.PublishMatchEnvironment(input.Actor!, input.Queue, input.ExpectedRevision.Value,
                    requestId.ToString("D"), environment, rules);
                return published is null
                    ? Results.Conflict(new { error = "匹配环境已被修改，请刷新后核对。" })
                    : State();
            }
            catch (ArgumentException error) { return Results.BadRequest(new { error = error.Message }); }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException or Persistence.OperationsCenterException)
            {
                Console.Error.WriteLine($"匹配环境发布失败：{error.Message}");
                return Results.Json(new { error = "暂时无法发布匹配环境，请刷新后核对生效状态。" }, statusCode: 503);
            }
        });
    }

    private static IResult State() => Results.Ok(new
    {
        nodeId = BuildInfo.NodeId,
        snapshot = MatchEnvironmentStore.Shared.Current,
        availableSets = MatchEnvironmentStore.AvailableSets(CardRulesetManager.Current),
    });

    private sealed record Change(string? Actor, string? Queue, long? ExpectedRevision, string? NodeId, string? RequestId,
        string? Name, string[]? AllowedSets, string[]? BannedCards);
}
