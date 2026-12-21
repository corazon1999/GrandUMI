using GrandUMI.Game.Ranked;
using GrandUMI.Persistence;

namespace GrandUMI.Game.Tournaments;

public sealed partial class TournamentStore
{
    private int _cloudSettlementPending = 1;

    private void ScheduleCloudSettlement(Tournament t)
    {
        if (t.Status == "completed" && !string.IsNullOrWhiteSpace(t.Champion))
            Interlocked.Exchange(ref _cloudSettlementPending, 1);
    }

    internal void SyncCloudChampions(RankedStore ranked,
        Func<IEnumerable<string>, IReadOnlyDictionary<string, TournamentAccountContact>> contacts)
    {
        if (Interlocked.Exchange(ref _cloudSettlementPending, 0) == 0) return;
        try
        {
            // 只读取结算所需字段，归档和公开范围不影响夺冠记录。
            var rows = new List<(string Id, string Owner, string Champion)>();
            using var db = Open();
            using var cmd = db.CreateCommand();
            cmd.CommandText = """
                SELECT id,json_extract(document,'$.owner'),json_extract(document,'$.champion')
                FROM tournaments WHERE json_extract(document,'$.status')='completed'
                  AND json_extract(document,'$.champion') IS NOT NULL;
                """;
            using (var reader = cmd.ExecuteReader())
                while (reader.Read())
                    rows.Add((reader.GetString(0), reader.GetString(1), reader.GetString(2)));
            var owners = contacts(rows.Select(row => row.Owner));
            ranked.SettleCloudChampions(rows.Where(row => !string.IsNullOrWhiteSpace(row.Champion)
                && owners.GetValueOrDefault(row.Owner)?.Qq == "515187762").Select(row => (row.Id, row.Champion)));
        }
        catch (Exception ex)
        {
            Interlocked.Exchange(ref _cloudSettlementPending, 1);
            Console.Error.WriteLine($"[赛事] 云赛事冠军结算失败，将重试：{ex.Message}");
        }
    }
}
