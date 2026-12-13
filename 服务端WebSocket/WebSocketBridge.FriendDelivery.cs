namespace GrandUMI;

public static partial class WebSocketBridge
{
    private static void PushQueuedFriendMessages(WsSession session)
    {
        if (!session.IsLoggedIn || session.Account is null) return;
        try
        {
            lock (session.FriendDeliveryGate)
            {
                if (session.FriendDelivery is { } pending && Environment.TickCount64 - pending.SentAt < 15000) return;
                var messages = session.SupportsFriendReceipt
                    ? _playerDataStore.PendingFriendMessages(session.Account)
                    : _playerDataStore.TakeQueuedFriendMessages(session.Account);
                if (messages.Count == 0) return;
                if (session.SupportsFriendReceipt)
                    session.FriendDelivery = (Guid.NewGuid().ToString("N"), messages.Select(m => m.Id).ToArray(), Environment.TickCount64);
                foreach (var message in messages)
                {
                    Send(session.SessionId, new
                    {
                        proto = "MsgFriendChat",
                        result = true,
                        id = message.Id,
                        text = message.Text,
                        fromAccount = message.FromAccount,
                        fromName = message.FromName,
                        toAccount = message.ToAccount,
                        toName = message.ToName,
                        sentAt = message.SentAt,
                        receipt = message.Id == messages[^1].Id ? session.FriendDelivery?.Key : null,
                    });
                }
            }
        }
        catch (Exception ex)
        {
            LogErr($"补发好友离线消息失败 {session.Account}: {ex.Message}");
        }
    }

}
