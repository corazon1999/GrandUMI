using GrandUMI.Cards;
using GrandUMI.Diagnostics;
using GrandUMI.Effects.Rules;
using GrandUMI.Game;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace GrandUMI;

internal static class LeaderIntroQuoteEndpoints
{
    private const string Path = "/internal/admin/leader-intro-quotes";

    internal static void Map(WebApplication app)
    {
        app.MapGet(Path, (HttpContext context) => MaintenanceControlEndpoints.CheckConnection(context) ?? State());
        app.MapPost(Path, (HttpContext context, Change input) =>
        {
            if (MaintenanceControlEndpoints.CheckConnection(context) is { } denial) return denial;
            if (!AdministratorPolicy.IsAuthorized(input.Actor)) return Results.StatusCode(403);
            if (input.NodeId != BuildInfo.NodeId)
                return Results.Conflict(new { error = "游戏活动节点已变化，请刷新后重新核对。" });
            if (!Guid.TryParse(input.RequestId, out var requestId) || input.ExpectedRevision is not >= 0 ||
                input.Number?.Trim() is not { Length: > 0 and <= 32 } number ||
                CardRulesetManager.Current.FindCard(number.ToUpperInvariant()) is not { Kind: CardKind.Leader } leader)
                return Results.BadRequest(new { error = "请选择当前卡库中的有效领航，并刷新配置版本。" });
            try
            {
                var quote = LeaderIntroQuoteStore.Normalize(input.Quote);
                var result = WebSocketBridge.PublishLeaderIntroQuote(input.Actor!, leader.Number, input.ExpectedRevision.Value,
                    requestId.ToString("D"), quote);
                return result is null
                    ? Results.Conflict(new { error = "出场台词已被修改，请刷新后重新核对。" })
                    : State();
            }
            catch (ArgumentException error) { return Results.BadRequest(new { error = error.Message }); }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException or Persistence.OperationsCenterException)
            {
                Console.Error.WriteLine($"领航出场台词发布失败：{error.Message}");
                return Results.Json(new { error = "暂时无法发布台词，请刷新后核对生效状态。" }, statusCode: 503);
            }
        });
    }

    private static IResult State()
    {
        var snapshot = LeaderIntroQuoteStore.Shared.Current;
        var catalog = CardRulesetManager.Current.Catalog.Values.Select(entry => entry.Info);
        var leaders = catalog.Concat(CardDatabase.SetCodes.SelectMany(CardDatabase.GetBySet))
            .DistinctBy(card => card.Number, StringComparer.OrdinalIgnoreCase)
            .Where(card => card.Kind == CardKind.Leader)
            .OrderBy(card => card.Number, StringComparer.Ordinal)
            .Select(card => new
            {
                card.Number,
                card.Name,
                quote = snapshot.Quotes.GetValueOrDefault(card.Number),
                defaultQuote = LeaderIntroQuoteStore.DefaultFor(card.Number, card.Name),
            });
        return Results.Ok(new { nodeId = BuildInfo.NodeId, snapshot.Revision, maximumLength = LeaderIntroQuoteStore.MaximumLength, leaders });
    }

    private sealed record Change(string? Actor, string? Number, long? ExpectedRevision, string? NodeId, string? RequestId, string? Quote);
}
