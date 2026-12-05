namespace GrandUmi.Admin;

internal sealed class AdminTitles(AdminGameClient game)
{
    private const string Endpoint = "http://localhost/internal/admin/titles";
    private const string Unavailable = "暂未收到称号服务确认，请刷新玩家详情后核对。";

    internal Task<IResult> Read(string? account, CancellationToken cancellationToken) =>
        game.ForwardJson(client => client.GetAsync(Endpoint + "?account=" + Uri.EscapeDataString(account ?? ""), cancellationToken), Unavailable, cancellationToken);

    internal Task<IResult> Write(string actor, Grant command, CancellationToken cancellationToken) =>
        game.ForwardJson(client => client.PostAsJsonAsync(Endpoint, new
        {
            actor, command.Account, command.Title, command.PreviousTitle, command.RequestId,
        }, cancellationToken), Unavailable, cancellationToken);

    internal sealed record Grant(string? Account, string? Title, string? PreviousTitle, string? RequestId);
}
