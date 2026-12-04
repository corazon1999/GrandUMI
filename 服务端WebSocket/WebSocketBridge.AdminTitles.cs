using System.Text.Json;
using GrandUMI.Game.Ranked;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    internal static void GrantSeasonTitle(string actor, string account, string title, string? previousTitle, string requestId)
    {
        const string operation = "player_title_grant";
        var detail = new { title, previousTitle };
        var correlation = RequirePrivilegedAuditIntent(actor, operation, account, requestId, detail, "admin_site");
        try
        {
            RankedStore.Default.GrantAdminTitle(actor, account, title, previousTitle, requestId);
        }
        catch
        {
            CompletePrivilegedAudit(actor, operation, account, correlation, "failed", detail, "admin_site");
            throw;
        }
        CompletePrivilegedAudit(actor, operation, account, correlation, "success", detail, "admin_site");
    }

    private static void SendSeasonTitleNotices(WsSession session)
    {
        if (session.Account is not { } account || !IsCurrentAccountSession(session)) return;
        try
        {
            var notices = RankedStore.Default.ReadSeasonTitleNotices(account)
                .Select(item => new { id = item.Id, title = item.Title, previousTitle = item.PreviousTitle }).ToArray();
            Send(session.SessionId, new { proto = "MsgSeasonTitleNotices", notices });
        }
        catch (Exception ex)
        {
            LogErr($"玩家称号提醒读取失败：{ex.Message}");
        }
    }

    private static void OnAckSeasonTitleNotice(WsSession session, Dictionary<string, JsonElement> message)
    {
        if (session.Account is not { } account || !IsCurrentAccountSession(session) ||
            !Guid.TryParse(Str(message, "id"), out var id)) return;
        try
        {
            RankedStore.Default.AcknowledgeSeasonTitleNotice(account, id.ToString("D"));
        }
        catch (Exception ex)
        {
            LogErr($"玩家称号提醒确认失败：{ex.Message}");
        }
        SendSeasonTitleNotices(session);
    }
}
