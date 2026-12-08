namespace GrandUmi.Admin;

internal sealed class AdminLeaderIntroQuotes(AdminGameClient game)
{
    private const string Endpoint = "http://localhost/internal/admin/leader-intro-quotes";
    private const string Unavailable = "游戏服务的领航台词通道暂不可用。";

    internal Task<IResult> Read(CancellationToken ct) =>
        game.ForwardJson(client => client.GetAsync(Endpoint, ct), Unavailable, ct);

    internal Task<IResult> Write(string actor, Change command, CancellationToken ct) =>
        game.ForwardJson(client => client.PostAsJsonAsync(Endpoint, new
        {
            actor, command.Number, command.Quote, command.ExpectedRevision, command.NodeId, command.RequestId,
        }, ct), Unavailable, ct);

    internal sealed record Change(string? Number, string? Quote, long? ExpectedRevision, string? NodeId, string? RequestId);
}
