using System.Text;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Game.Ranked;

public sealed partial class RankedStore
{
    private const string CloudPrefix = "云赛事冠军 ";
    private const string CloudActor = "system:cloud-champion";
    private static readonly (int Value, string Symbol)[] RomanDigits =
    [
        (1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"),
        (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")
    ];

    internal static string CloudTitle(int wins)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(wins);
        var text = new StringBuilder(CloudPrefix);
        foreach (var (value, symbol) in RomanDigits)
            while (wins >= value)
            {
                text.Append(symbol);
                wins -= value;
            }
        return text.ToString();
    }

    internal void SettleCloudChampions(IEnumerable<(string Id, string Account)> winners)
    {
        if (!HasSeasonArchives) return;
        lock (_gate)
        {
            Initialize();
            using var db = OpenSeasonTitleDatabase(_seasonTitleEquipmentDatabasePath, writable: true);
            using var tx = db.BeginTransaction(deferred: false);
            // 首次建账和补发一起提交。历史手工称号可能已经包含这些胜场，不能重复相加。
            var backfill = !HasSeasonTitleTable(db, tx, "rank_cloud_wins");
            using var cmd = db.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                CREATE TABLE IF NOT EXISTS rank_cloud_wins(
                    tournament_id TEXT PRIMARY KEY, account_key TEXT NOT NULL, level INTEGER NOT NULL);
                CREATE INDEX IF NOT EXISTS ix_cloud_wins_account ON rank_cloud_wins(account_key,level);
                """;
            cmd.ExecuteNonQuery();
            foreach (var group in winners.GroupBy(w => HashAccount(w.Account)))
            {
                cmd.Parameters.Clear();
                cmd.Parameters.AddWithValue("$key", group.Key);
                cmd.CommandText = "SELECT COALESCE(MAX(level),0) FROM rank_cloud_wins WHERE account_key=$key";
                var level = Convert.ToInt32(cmd.ExecuteScalar());
                cmd.CommandText = "INSERT OR IGNORE INTO rank_cloud_wins VALUES($event,$key,0)";
                var id = cmd.Parameters.Add("$event", SqliteType.Text);
                var added = 0;
                foreach (var win in group)
                {
                    id.Value = win.Id;
                    added += cmd.ExecuteNonQuery();
                }
                if (added == 0) continue;

                // 自动结算前只存在管理站和历史赛季发放的固定等级。
                if (level == 0)
                {
                    var owned = ReadSeasonTitles(group.Key);
                    level = new[] { 5, 3, 2, 1 }.FirstOrDefault(n => owned.Contains(CloudTitle(n)));
                }
                var previous = level == 0 ? null : CloudTitle(level);
                level = backfill ? Math.Max(level, added) : level + added;
                var title = CloudTitle(level);
                cmd.Parameters.AddWithValue("$level", level);
                cmd.Parameters.AddWithValue("$title", title);
                cmd.Parameters.AddWithValue("$old", (object?)previous ?? DBNull.Value);
                cmd.Parameters.AddWithValue("$now", ChatDecorationUtcText(DateTime.UtcNow));
                cmd.Parameters.AddWithValue("$actor", CloudActor);
                cmd.Parameters.AddWithValue("$request", Guid.NewGuid().ToString("D"));
                cmd.Parameters.AddWithValue("$silent", previous == title ? 1 : 0);
                cmd.CommandText = """
                    UPDATE rank_cloud_wins SET level=$level WHERE account_key=$key AND level=0;
                    UPDATE rank_admin_title_changes SET active=0
                      WHERE account_key=$key AND active=1 AND title LIKE '云赛事冠军 %';
                    INSERT INTO rank_admin_title_changes(request_id,account_key,actor,title,previous_title,created_at_utc,acknowledged)
                      VALUES($request,$key,$actor,$title,$old,$now,$silent);
                    UPDATE rank_season_title_equipment SET title=$title,updated_at_utc=$now
                      WHERE account_key=$key AND title LIKE '云赛事冠军 %';
                    UPDATE rank_season_title_equipment_state SET revision=revision+1 WHERE id=1;
                    """;
                cmd.ExecuteNonQuery();
            }
            tx.Commit();
        }
    }
}
