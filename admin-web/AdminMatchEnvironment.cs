namespace GrandUmi.Admin;

internal sealed class AdminMatchEnvironment(AdminGameClient game)
{
    private const string Endpoint = "http://localhost/internal/admin/match-environment";
    private const string Unavailable = "游戏服务的匹配环境通道暂不可用。";

    internal Task<IResult> Read(CancellationToken ct) =>
        game.ForwardJson(client => client.GetAsync(Endpoint, ct), Unavailable, ct);

    internal Task<IResult> Write(string actor, Change command, CancellationToken ct) =>
        game.ForwardJson(client => client.PostAsJsonAsync(Endpoint, new
        {
            actor, command.Queue, command.ExpectedRevision, command.NodeId, command.RequestId,
            command.Name, command.AllowedSets, command.BannedCards,
        }, ct), Unavailable, ct);

    internal sealed record Change(string? Queue, long? ExpectedRevision, string? NodeId, string? RequestId,
        string? Name, string[]? AllowedSets, string[]? BannedCards);
}
