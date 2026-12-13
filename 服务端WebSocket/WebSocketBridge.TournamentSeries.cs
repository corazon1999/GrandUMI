using GrandUMI.Game.Tournaments;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    internal static void SendTournamentSeriesResult(TournamentTable table)
    {
        var game = table.Games[^1];
        // 单局终局界面按刚结束的房间匹配，避免下一局收到迟到的比分。
        foreach (var account in new[] { table.Player0, table.Player1 })
        {
            if (FindTournamentSession(account) is not { } session) continue;
            try
            {
                SendTournamentWire(session.SessionId, new
                {
                    proto = "MsgTournamentSeries", game.RoomId, game.Outcome, table.Wins0, table.Wins1,
                    gameNumber = table.Games.Count, table.Confirmed, seat = account == table.Player0 ? 0 : 1,
                });
            }
            catch (Exception ex) { LogErr($"赛事单局比分通知失败：{ex.Message}"); }
        }
    }
}
