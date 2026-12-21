using System.Security.Cryptography;
using System.Text;
using GrandUMI.Persistence;

namespace GrandUMI.Game.Tournaments;

public sealed partial class TournamentStore
{
    // 已核对的三场历史赛事，依次为 12 月 10 日纯瑞士轮前四、15 日冠军、17 日冠军。
    // 使用赛事编号、主办账号和按名次排列的获奖账号联合摘要，避免将玩家账号写入代码。
    private const string VerifiedFlameRoster = "3916CC1B649E35A01D3BB6B53FC57A5F0054DA0FE796353180FF015F7C0A038C";
    private static readonly (string Id, int Places)[] FlameEvents =
    [
        ("95519c708d544e0b9b5880228b9e2195", 4),
        ("2a8cfe217b2945dea02ece514a923ae1", 1),
        ("baa1ed14ee574a5a93a410d06610651e", 1)
    ];

    internal void BackfillFlameCardBacks(PlayerDataStore players)
    {
        using var db = Open();
        var events = FlameEvents.Select(item => ReadById(db, null, item.Id)).ToArray();
        if (events.All(t => t is null)) return;
        var awards = ResolveFlameAwards(events);
        var added = players.GrantFlameCardBacks(awards);
        Console.WriteLine($"[赛事] 烧烧果实争夺战卡背核对 {awards.Count} 个名额，新增 {added} 份。");
    }

    internal static List<(string TournamentId, string Account)> ResolveFlameAwards(
        IReadOnlyList<Tournament?> events, string expectedRoster = VerifiedFlameRoster)
    {
        if (events.Count != FlameEvents.Length) throw new InvalidOperationException("历史赛事数量不符。");
        var awards = new List<(string, string)>();
        var roster = new List<string>();
        for (var i = 0; i < FlameEvents.Length; i++)
        {
            var (id, places) = FlameEvents[i];
            var t = events[i];
            if (t is null || t.Id != id || t.Status != "completed" || string.IsNullOrWhiteSpace(t.Champion)
                || t.Rounds.Count == 0 || t.Rounds.Any(r => r.Tables.Any(m => !m.Confirmed))
                || t.Appeals.Any(a => a.Status == "open"))
                throw new InvalidOperationException($"赛事 {id} 缺失或成绩未确认。");

            // 淘汰赛冠军以已确认的决赛结果为准，不能取瑞士轮积分第一名。
            string[] accounts;
            if (places == 1)
            {
                if (t.CurrentRound is not { Stage: "cut", Tables: [var final] } || !Same(final.Winner, t.Champion))
                    throw new InvalidOperationException($"赛事 {id} 决赛与冠军记录不一致。");
                accounts = [t.Champion];
            }
            else
            {
                accounts = Standings(t).Take(places).Select(s => s.Account).ToArray();
                if (t.CutSize != 1 || accounts.Length != places || !Same(accounts[0], t.Champion))
                    throw new InvalidOperationException($"赛事 {id} 瑞士轮名次异常。");
            }
            foreach (var account in accounts)
            {
                awards.Add((id, account));
                roster.Add($"{id}:{t.Owner.ToUpperInvariant()}:{account.ToUpperInvariant()}");
            }
        }
        var digest = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n', roster))));
        if (digest != expectedRoster) throw new InvalidOperationException("烧烧果实争夺战卡背获奖名单与核对结果不符。");
        return awards;
    }
}
