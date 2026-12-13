using System.Text.Json;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    private static void OnBindDonLineup(WsSession session, Dictionary<string, JsonElement> msg)
    {
        if (!TryRequirePlayer(session)) return;
        try
        {
            var snapshot = _playerDataStore.BindDonLineup(session.Account!,
                Str(msg, "deckName") ?? "", Str(msg, "lineup"));
            SendPlayerData(session, snapshot);
        }
        catch (Exception ex) { SendPlayerDataError(session, ex, "更新咚卡外观失败"); }
    }
}
