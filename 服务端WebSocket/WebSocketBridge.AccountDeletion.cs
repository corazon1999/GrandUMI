using System.Text.Json;
using GrandUMI.Game;
using GrandUMI.Persistence;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    private static AccountDeletionService? _accountDeletion;

    internal static void ConfigureAccountDeletion(AccountDeletionService? service) => _accountDeletion = service;

    private static void OnAccountDeletion(WsSession session, IReadOnlyDictionary<string, JsonElement> msg)
    {
        var id = Str(msg, "requestId");
        var account = session.Account;
        var action = Str(msg, "action") ?? "";
        bool Current() => account is not null && session.Account == account && !session.IsQqAccessRevoked
            && IsCurrentAccountSession(session);
        void Respond(AccountDeletionReply reply) => Send(session.SessionId, new
        {
            proto = "MsgAccountDeletion",
            requestId = id is { Length: 32 } ? id : null,
            result = reply.Result,
            logStr = reply.Message,
            mode = reply.Mode,
            state = reply.State,
            revision = reply.Revision,
            dueAt = reply.DueAt,
            serverNow = reply.ServerNow,
        });

        if (!Current() || msg.ContainsKey("targetAccount") || Str(msg, "account") != account)
        {
            Respond(new(false, "请登录本人账号后操作。"));
            return;
        }
        if (_accountDeletion is null)
        {
            Respond(new(false, "当前环境未开放自助注销，共享账号受到保护。"));
            return;
        }
        var allowed = action == "status"
            ? session.TryConsumeRateLimit("deletion-status", 5, 0.5)
            : session.TryConsumeRateLimit("deletion-password", 5, 1.0 / 15);
        if (!allowed)
        {
            Respond(new(false, "操作过于频繁，请稍后重试。"));
            return;
        }
        if (action == "apply" && (StatusOf(session) != "idle" || MatchAccountReservations.ContainsKey(account!)
            || GameRoomManager.TryGetAccountRoomOccupancy(account, out _)))
        {
            Respond(new(false, "请先结束对局、观战或匹配，再提交申请。"));
            return;
        }

        try
        {
            Respond(_accountDeletion.Handle(account!, new AccountDeletionCommand(id ?? "", action, account!,
                Str(msg, "mode"), Str(msg, "revision"), Str(msg, "currentPassword"),
                Str(msg, "confirmation"), Bool(msg, "accepted")), Current));
        }
        catch (Exception ex)
        {
            LogErr($"注销请求处理异常：{ex.GetType().Name}");
            Respond(new(false, "暂时无法确认注销状态，请刷新后核对。"));
        }
    }
}
