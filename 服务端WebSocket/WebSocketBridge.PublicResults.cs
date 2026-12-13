using GrandUMI.Game.Tournaments;
using Microsoft.AspNetCore.Http;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    internal static IResult PublicTournamentResults(HttpContext context)
    {
        context.Response.Headers.CacheControl = "private, no-store";
        var store = TournamentRuntime.Store;
        if (store is null) return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        return ReadTournamentResults(store, context.Request.Query);
    }

    internal static IResult ReadTournamentResults(TournamentStore store, IQueryCollection query)
    {
        if (query.TryGetValue("id", out var id))
        {
            // 不区分未知、未发布、已撤回和已归档的赛事。
            if (!Guid.TryParseExact(id.ToString(), "N", out var key) ||
                store.ReadPublicResult(key.ToString("N")) is not { } detail) return Results.NotFound();
            return Results.Json(detail, TournamentStore.JsonOptions);
        }
        var stage = query["stage"].ToString();
        var page = 1;
        if (stage is not ("" or "swiss" or "cut") ||
            query.TryGetValue("page", out var raw) && (!int.TryParse(raw, out page) || page < 1))
            return Results.BadRequest();
        return Results.Json(store.ReadPublicResults(page, stage), TournamentStore.JsonOptions);
    }
}
