using Microsoft.Data.Sqlite;

namespace GrandUMI.Game.Ranked;

internal sealed record SeasonTitleNotice(string Id, string Title, string? PreviousTitle);
internal sealed record AdminTitleState(IReadOnlyList<string> Catalog, IReadOnlyList<string> Owned,
    IReadOnlyList<string> Granted, IReadOnlyList<string> UpgradeableCloudTitles);

public sealed partial class RankedStore
{
    private const string CloudChampionTitleV = "云赛事冠军 V";
    private static readonly string[] LegacyCloudChampionTitles = ["云赛事冠军 I", "云赛事冠军 II", "云赛事冠军 III"];
    private static readonly IReadOnlyList<string> AdminTitleCatalog = Array.AsReadOnly<string>(
    [
        "S1 海贼王", "S1 四皇", "S1 海军元帅", "S1 海军大将", "S1 世界之王", "S1 五老星",
        .. LegacyCloudChampionTitles, CloudChampionTitleV,
    ]);

    private static bool IsLegacyCloudUpgrade(string title, string? previousTitle) =>
        title == CloudChampionTitleV && previousTitle is not null && LegacyCloudChampionTitles.Contains(previousTitle);

    internal AdminTitleState GetAdminTitleState(string account)
    {
        var key = HashAccount(account);
        lock (_gate)
        {
            Initialize();
            var owned = ReadSeasonTitles(key);
            var granted = ReadActiveAdminTitles(key).Select(item => item.Title).ToArray();
            return new(AdminTitleCatalog, owned, granted,
                LegacyCloudChampionTitles.Where(title => owned.Contains(title) && !granted.Contains(title)).ToArray());
        }
    }

    internal void GrantAdminTitle(string actor, string account, string title, string? previousTitle, string requestId)
    {
        if (!HasSeasonArchives || !AdminTitleCatalog.Contains(title, StringComparer.Ordinal) ||
            previousTitle == title || (previousTitle is not null && !AdminTitleCatalog.Contains(previousTitle, StringComparer.Ordinal)))
            throw new SeasonTitleValidationException("请从称号目录选择有效的授予或替换项。");

        var key = HashAccount(account);
        lock (_gate)
        {
            Initialize();
            var earned = ReadSeasonTitles(key, includeAdminGrants: false);
            using var connection = OpenSeasonTitleDatabase(_seasonTitleEquipmentDatabasePath, writable: true);
            using var transaction = connection.BeginTransaction(deferred: false);
            using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.Parameters.AddWithValue("$id", requestId);
            command.Parameters.AddWithValue("$key", key);
            command.Parameters.AddWithValue("$actor", actor);
            command.Parameters.AddWithValue("$title", title);
            command.Parameters.AddWithValue("$previous", (object?)previousTitle ?? DBNull.Value);
            command.Parameters.AddWithValue("$now", ChatDecorationUtcText(DateTime.UtcNow));
            command.CommandText = """
                SELECT account_key=$key AND actor=$actor AND title=$title AND previous_title IS $previous
                FROM rank_admin_title_changes WHERE request_id=$id;
                """;
            if (command.ExecuteScalar() is long existing)
            {
                if (existing == 1) return;
                throw new SeasonTitleValidationException("请求编号已用于其他称号操作，请重新确认。");
            }
            if (title.StartsWith(CloudPrefix, StringComparison.Ordinal) || previousTitle?.StartsWith(CloudPrefix, StringComparison.Ordinal) == true)
            {
                command.Parameters.AddWithValue("$system", CloudActor);
                command.CommandText = "SELECT 1 FROM rank_admin_title_changes WHERE account_key=$key AND actor=$system AND active=1;";
                if (command.ExecuteScalar() is not null)
                    throw new SeasonTitleValidationException("该玩家的云赛事冠军称号已按比赛成绩自动结算。");
            }
            command.CommandText = "SELECT 1 FROM rank_admin_title_changes WHERE account_key=$key AND title=$title AND active=1;";
            if (earned.Contains(title, StringComparer.Ordinal) || command.ExecuteScalar() is not null)
                throw new SeasonTitleValidationException("该玩家已拥有所选称号。");
            if (previousTitle is not null)
            {
                command.CommandText = "UPDATE rank_admin_title_changes SET active=0 WHERE account_key=$key AND title=$previous AND active=1;";
                var upgradesLegacyTitle = IsLegacyCloudUpgrade(title, previousTitle) && earned.Contains(previousTitle);
                if (command.ExecuteNonQuery() != 1 && !upgradesLegacyTitle)
                    throw new SeasonTitleValidationException("该称号已变更，或属于赛季结算，请刷新后核对。");
                if (upgradesLegacyTitle || !earned.Contains(previousTitle, StringComparer.Ordinal))
                {
                    command.Parameters.AddWithValue("$equipped", upgradesLegacyTitle ? title : DBNull.Value);
                    command.CommandText = """
                        UPDATE rank_season_title_equipment SET title=$equipped,updated_at_utc=$now
                        WHERE account_key=$key AND title=$previous;
                        """;
                    command.ExecuteNonQuery();
                }
            }
            command.CommandText = """
                INSERT INTO rank_admin_title_changes(request_id,account_key,actor,title,previous_title,created_at_utc)
                VALUES($id,$key,$actor,$title,$previous,$now);
                UPDATE rank_season_title_equipment_state SET revision=revision+1 WHERE id=1;
                """;
            command.ExecuteNonQuery();
            transaction.Commit();
        }
    }

    private IReadOnlyList<(string Key, string Title, string? UpgradedTitle, bool Automatic)> ReadActiveAdminTitles(string? key = null)
    {
        using var connection = OpenSeasonTitleDatabase(_seasonTitleEquipmentDatabasePath);
        using var read = connection.CreateCommand();
        read.CommandText = "SELECT account_key,title,previous_title,actor FROM rank_admin_title_changes WHERE active=1";
        if (key is not null)
        {
            read.CommandText += " AND account_key=$key";
            read.Parameters.AddWithValue("$key", key);
        }
        using var reader = read.ExecuteReader();
        var titles = new List<(string, string, string?, bool)>();
        while (reader.Read())
        {
            var title = reader.GetString(1);
            var previous = reader.IsDBNull(2) ? null : reader.GetString(2);
            titles.Add((reader.GetString(0), title,
                IsLegacyCloudUpgrade(title, previous) ? previous : null, reader.GetString(3) == CloudActor));
        }
        return titles;
    }

    internal IReadOnlyList<SeasonTitleNotice> ReadSeasonTitleNotices(string account)
    {
        if (!HasSeasonArchives) return [];
        using var connection = OpenSeasonTitleDatabase(_seasonTitleEquipmentDatabasePath);
        using var read = connection.CreateCommand();
        read.CommandText = """
            SELECT request_id,title,previous_title FROM rank_admin_title_changes
            WHERE account_key=$key AND acknowledged=0 ORDER BY created_at_utc,request_id LIMIT 25;
            """;
        read.Parameters.AddWithValue("$key", HashAccount(account));
        using var reader = read.ExecuteReader();
        var notices = new List<SeasonTitleNotice>();
        while (reader.Read()) notices.Add(new(reader.GetString(0), reader.GetString(1), reader.IsDBNull(2) ? null : reader.GetString(2)));
        return notices;
    }

    internal void AcknowledgeSeasonTitleNotice(string account, string id)
    {
        if (!HasSeasonArchives) return;
        using var connection = OpenSeasonTitleDatabase(_seasonTitleEquipmentDatabasePath, writable: true);
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE rank_admin_title_changes SET acknowledged=1 WHERE account_key=$key AND request_id=$id AND acknowledged=0;";
        command.Parameters.AddWithValue("$key", HashAccount(account));
        command.Parameters.AddWithValue("$id", id);
        command.ExecuteNonQuery();
    }
}
