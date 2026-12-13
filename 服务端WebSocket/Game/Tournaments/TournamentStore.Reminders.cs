using Microsoft.Data.Sqlite;

namespace GrandUMI.Game.Tournaments;

public sealed partial class TournamentStore
{
    private static bool EligibleForReminders(TournamentEntrant e) => e.Status is "registered" or "waitlist" or "active";

    internal bool SetEventSubscription(string id, string actor, string? contactHash, bool? enabled, long now)
    {
        var key = actor.ToUpperInvariant();
        lock (_gate)
        {
            using var c = Open();
            using var tx = c.BeginTransaction(deferred: enabled is null);
            var t = ReadById(c, tx, id) ?? throw new InvalidOperationException("赛事不存在。");
            Require(t.Entrants.Any(e => Same(e.Account, actor)), "请先报名本场赛事。");
            using var command = c.CreateCommand();
            command.Transaction = tx;
            command.Parameters.AddWithValue("$id", id);
            command.Parameters.AddWithValue("$key", key);
            if (enabled is null)
            {
                command.CommandText = "SELECT contact_hash FROM tournament_subscriptions WHERE tournament_id=$id AND account=$key";
                return command.ExecuteScalar() is string saved && (contactHash is null || contactHash == saved);
            }
            if (enabled.Value)
            {
                Require(!string.IsNullOrEmpty(contactHash), "本账号暂时无法接收赛事邮件。");
                Require(t.Status is "approved" or "swiss" or "cut" && t.Entrants.Any(e => Same(e.Account, actor) && EligibleForReminders(e)),
                    "只有本场有效参赛选手可以订阅提醒。");
                command.CommandText = """
                    INSERT INTO tournament_subscriptions(tournament_id,account,contact_hash,consent_at)
                    VALUES($id,$key,$hash,$at) ON CONFLICT(tournament_id,account)
                    DO UPDATE SET contact_hash=$hash,consent_at=$at
                    """;
                command.Parameters.AddWithValue("$hash", contactHash!);
                command.Parameters.AddWithValue("$at", now);
            }
            else command.CommandText = "DELETE FROM tournament_subscriptions WHERE tournament_id=$id AND account=$key";
            command.ExecuteNonQuery();
            tx.Commit();
            return enabled.Value;
        }
    }

    private static void PruneEventSubscriptions(SqliteConnection c, SqliteTransaction tx, Tournament t)
    {
        var terminal = t.Status is "completed" or "cancelled";
        if (!terminal && t.Entrants.All(EligibleForReminders)) return;
        using var command = c.CreateCommand();
        command.Transaction = tx;
        command.Parameters.AddWithValue("$id", t.Id);
        if (terminal)
        {
            command.CommandText = """
                DELETE FROM tournament_subscriptions WHERE tournament_id=$id;
                DELETE FROM tournament_reminders WHERE tournament_id=$id;
                DELETE FROM tournament_codes WHERE tournament_id=$id;
                """;
        }
        else
        {
            command.CommandText = """
                DELETE FROM tournament_subscriptions WHERE tournament_id=$id
                AND account IN (SELECT value FROM json_each($removed))
                """;
            command.Parameters.AddWithValue("$removed", System.Text.Json.JsonSerializer.Serialize(
                t.Entrants.Where(e => !EligibleForReminders(e)).Select(e => e.Account.ToUpperInvariant())));
        }
        command.ExecuteNonQuery();
    }

    internal Dictionary<string, string> ReadEventSubscriptions(string id)
    {
        using var c = Open();
        using var command = c.CreateCommand();
        command.CommandText = "SELECT account,contact_hash FROM tournament_subscriptions WHERE tournament_id=$id";
        command.Parameters.AddWithValue("$id", id);
        using var rows = command.ExecuteReader();
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        while (rows.Read()) result.Add(rows.GetString(0), rows.GetString(1));
        return result;
    }

    internal HashSet<(string, string, string)> UnavailableReminders(string id, long now)
    {
        using var c = Open();
        using var command = c.CreateCommand();
        command.CommandText = """
            SELECT account,event_key,channel FROM tournament_reminders
            WHERE tournament_id=$id AND (delivered=1 OR attempts>=3 OR next_at>$now)
            """;
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$now", now);
        using var rows = command.ExecuteReader();
        var result = new HashSet<(string, string, string)>();
        while (rows.Read()) result.Add((rows.GetString(0), rows.GetString(1), rows.GetString(2)));
        return result;
    }

    // 同一事件和通道共用一次领取。写入前核对赛事版本和最新授权，发送过程不占用赛事事务。
    internal bool ClaimReminder(TournamentReminder notice, string? contactHash, long now)
    {
        if (now >= notice.ExpiresAt) return false;
        using var c = Open();
        using var command = c.CreateCommand();
        command.CommandText = """
            INSERT INTO tournament_reminders(tournament_id,account,event_key,channel,attempts,next_at,delivered)
            SELECT $id,$account,$event,$channel,1,$next,0
            WHERE EXISTS (SELECT 1 FROM tournaments WHERE id=$id AND revision=$revision)
              AND ($hash IS NULL OR EXISTS (
                SELECT 1 FROM tournament_subscriptions WHERE tournament_id=$id AND account=$account AND contact_hash=$hash))
            ON CONFLICT(tournament_id,account,event_key,channel) DO UPDATE SET attempts=attempts+1,next_at=$next
            WHERE delivered=0 AND attempts<3 AND next_at<=$now
            """;
        BindReminder(command, notice, contactHash);
        command.Parameters.AddWithValue("$revision", notice.Revision);
        command.Parameters.AddWithValue("$hash", (object?)contactHash ?? DBNull.Value);
        command.Parameters.AddWithValue("$now", now);
        command.Parameters.AddWithValue("$next", now + 30_000);
        return command.ExecuteNonQuery() == 1;
    }

    internal void CompleteReminder(TournamentReminder notice, string? contactHash)
    {
        using var c = Open();
        using var command = c.CreateCommand();
        command.CommandText = """
            UPDATE tournament_reminders SET delivered=1
            WHERE tournament_id=$id AND account=$account AND event_key=$event AND channel=$channel
            """;
        BindReminder(command, notice, contactHash);
        command.ExecuteNonQuery();
    }

    private static void BindReminder(SqliteCommand command, TournamentReminder notice, string? contactHash)
    {
        command.Parameters.AddWithValue("$id", notice.TournamentId);
        command.Parameters.AddWithValue("$account", notice.Account.ToUpperInvariant());
        command.Parameters.AddWithValue("$event", notice.EventKey);
        command.Parameters.AddWithValue("$channel", contactHash is null ? "online" : "email");
    }
}
