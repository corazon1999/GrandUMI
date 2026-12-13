using System.Text.Json;
using System.Text.Json.Nodes;
using GrandUMI.Game.Tournaments;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Persistence;

internal sealed partial class AccountDeletionService
{
    private const string Anonymous = "已注销玩家";
    private static readonly (string Schema, string Path)[] HistoryFiles =
    [
        ("stats", "leader-stats.db"), ("standard", "ranked.db"), ("wild", "ranked-wild.db"),
        ("events", "tournaments.db"), ("activity", "online-player-history.db"),
        ("replays", Path.Combine("CloudReplays", "cloud-replays.db")),
    ];

    private static bool HasTable(SqliteConnection db, SqliteTransaction? tx, string schema, string table)
    {
        using var query = Command(db, tx, $"SELECT 1 FROM {schema}.sqlite_master WHERE type='table' AND name=$table",
            ("table", table));
        return query.ExecuteScalar() is not null;
    }

    // 只在独占启动期运行。此时未打开常驻 WAL 连接，未恢复房间，也没有登录或异步写回。
    internal int ProcessDueBeforeStartup()
    {
        if (_fixed is not null || !File.Exists(_credentialPath)) return 0;
        var completed = 0;
        try
        {
            using var db = OpenCredentials(readOnly: false);
            if (!HasTable(db, null, "main", "account_deletion_requests")) return 0;
            var now = _clock.GetUtcNow().ToUnixTimeMilliseconds();
            var due = new List<string>();
            using (var select = Command(db, null, """
                SELECT account_key FROM account_deletion_requests WHERE state='pending' AND due_at <= $now
                """, ("now", now)))
            using (var rows = select.ExecuteReader())
                while (rows.Read()) due.Add(rows.GetString(0));
            if (due.Count == 0) return 0;

            var root = Path.GetDirectoryName(_credentialPath)!;
            var replayRoot = Path.Combine(root, "CloudReplays");
            var persist = Path.Combine(root, "Persist");
            var pending = Path.Combine(replayRoot, "pending");
            if (Directory.Exists(persist) && Directory.EnumerateFiles(persist, "*.jsonl").Any()
                || Directory.Exists(pending) && Directory.EnumerateFiles(pending, "*.meta.json").Any())
            {
                Console.WriteLine("[账号注销] 尚有待恢复对局或回放，延期至下次安全启动。");
                return 0;
            }

            foreach (var (schema, relative) in HistoryFiles)
            {
                var path = Path.Combine(root, relative);
                if (!File.Exists(path) || File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint))
                    throw new InvalidOperationException("注销涉及的本地库未就绪。");
                Execute(db, null, $"ATTACH DATABASE $path AS {schema}", ("path", path));
            }
            // 多库 WAL 没有跨文件崩溃原子性。先切回回滚日志，随后由各库正常初始化恢复 WAL。
            foreach (var schema in HistoryFiles.Select(item => item.Schema).Prepend("main"))
            {
                using var mode = Command(db, null, $"PRAGMA {schema}.journal_mode=DELETE");
                if (mode.ExecuteScalar() as string != "delete") throw new InvalidOperationException("无法启用回滚日志。");
                Execute(db, null, $"PRAGMA {schema}.synchronous=FULL");
            }
            foreach (var key in due)
            {
                try
                {
                    if (Complete(db, key, now, replayRoot)) completed++;
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine($"[账号注销] 单项处理失败，保留申请供重试：{ex.GetType().Name}");
                }
            }
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[账号注销] 独立环境未就绪，保留申请供重试：{ex.GetType().Name}");
        }
        return completed;
    }

    private static bool Complete(SqliteConnection db, string key, long now, string replayRoot)
    {
        using var tx = db.BeginTransaction(deferred: false);
        var request = Read(db, tx, key);
        if (request.State != "pending" || request.DueAt is null || now < request.DueAt) return false;
        using var identity = Command(db, tx, """
            SELECT a.account FROM shared_accounts a JOIN players p ON p.account_key=a.account_key
            WHERE a.account_key=$key AND a.account=p.account
            """, ("key", key));
        var account = identity.ExecuteScalar() as string;
        var password = PasswordHash(db, tx, key);
        if (account is null || account.ToUpperInvariant() != key || AdministratorPolicy.IsAuthorized(account)
            || password is null || request.Stamp != Digest(password))
        {
            Save(db, tx, key, "invalidated");
            tx.Commit();
            return false;
        }

        var tournaments = AnonymizeTournaments(db, tx, account);
        if (tournaments < 0) return false;
        var matches = AnonymizeMatches(db, tx, key);
        AnonymizeReplays(db, tx, account, replayRoot);
        Execute(db, tx, """
            DELETE FROM display_name_sync_outbox WHERE account=$account COLLATE NOCASE;
            DELETE FROM shared_international_email_challenges AS e
                WHERE EXISTS (SELECT 1 FROM shared_international_accounts AS i
                    WHERE i.account_key=$key AND i.scope=e.scope AND i.email_key=e.email_key);
            DELETE FROM account_deletion_requests WHERE account_key=$key;
            """, ("account", account), ("key", key));
        // 玩家外键级联到卡组、动态、好友和卡背，账号外键级联到凭证、会话、找回、邮箱和绑定。
        if (Execute(db, tx, "DELETE FROM players WHERE account_key=$key", ("key", key)) != 1
            || Execute(db, tx, "DELETE FROM shared_accounts WHERE account_key=$key", ("key", key)) != 1)
            throw new InvalidOperationException("注销主体已变化。");
        Execute(db, tx, """
            INSERT INTO account_deletion_receipts(revision,completed_at,matches,tournaments)
            VALUES($revision,$now,$matches,$tournaments)
            """, ("revision", request.Revision), ("now", now), ("matches", matches), ("tournaments", tournaments));
        // 公开榜单快照包含冠军昵称，不能在启动期间恢复注销前的副本。该缓存可从战绩重建。
        File.Delete(Path.Combine(Path.GetDirectoryName(db.DataSource)!, "leader-stats.db.public-v1.json.gz"));
        tx.Commit();
        return true;
    }

    private static int AnonymizeMatches(SqliteConnection db, SqliteTransaction tx, string key)
    {
        var hash = Digest(key).ToLowerInvariant();
        // 每场独立的随机身份，在同一场的战绩、最强使用者、排位及分数流水中保持一致。
        Execute(db, tx, """
            CREATE TEMP TABLE IF NOT EXISTS deleted_seats(match_id TEXT PRIMARY KEY, anon TEXT NOT NULL);
            DELETE FROM deleted_seats;
            """);
        string[] tables = ["stats.match_results", "stats.champion_match_results", "standard.ranked_matches", "wild.ranked_matches"];
        foreach (var table in tables)
        {
            Execute(db, tx, $"""
                INSERT OR IGNORE INTO deleted_seats
                    SELECT match_id,lower(hex(randomblob(32))) FROM {table} WHERE player0_key=$hash OR player1_key=$hash;
                UPDATE {table} AS m SET
                    player0_key=CASE WHEN player0_key=$hash THEN s.anon ELSE player0_key END,
                    player1_key=CASE WHEN player1_key=$hash THEN s.anon ELSE player1_key END
                FROM deleted_seats s WHERE m.match_id=s.match_id AND (player0_key=$hash OR player1_key=$hash);
                """, ("hash", hash));
        }
        foreach (var schema in new[] { "standard", "wild" })
        {
            Execute(db, tx, $"""
                UPDATE {schema}.rank_rating_events AS e SET account_key=coalesce(
                    (SELECT anon FROM deleted_seats WHERE match_id=e.match_id),lower(hex(randomblob(32))))
                WHERE account_key=$hash
                """, ("hash", hash));
            string[] tablesWithAccount = ["rank_profiles", "rank_factions", "rank_exchange_wallets",
                "chat_decoration_ownership", "chat_decoration_equipment", "chat_decoration_operations",
                "hunter_regions", "rank_bounty_season_factions", "rank_season_honors", "rank_admin_test_honors",
                "rank_season_title_equipment", "rank_admin_title_changes"];
            foreach (var table in tablesWithAccount)
                if (HasTable(db, tx, schema, table))
                    Execute(db, tx, $"DELETE FROM {schema}.{table} WHERE account_key=$hash", ("hash", hash));
        }
        Execute(db, tx, """
            UPDATE activity.daily_active_players SET player_key=hex(randomblob(32)) WHERE player_key=upper($hash)
            """, ("hash", hash));
        using var count = Command(db, tx, "SELECT count(*) FROM deleted_seats");
        return Convert.ToInt32(count.ExecuteScalar());
    }

    private static int AnonymizeTournaments(SqliteConnection db, SqliteTransaction tx, string account)
    {
        var changes = new List<Tournament>();
        bool Same(string? value) => string.Equals(value, account, StringComparison.OrdinalIgnoreCase);
        using (var query = Command(db, tx, "SELECT document FROM events.tournaments"))
        using (var rows = query.ExecuteReader())
        {
            while (rows.Read())
            {
                var t = JsonSerializer.Deserialize<Tournament>(rows.GetString(0), TournamentStore.JsonOptions)
                    ?? throw new InvalidDataException("赛事记录损坏。");
                var tables = t.Rounds.SelectMany(round => round.Tables).ToList();
                var entrant = t.Entrants.FindIndex(e => Same(e.Account));
                if (entrant < 0 && !Same(t.Owner) && !Same(t.Champion) && !t.Managers.Any(Same) && !t.Judges.Any(Same)
                    && !t.Audit.Any(a => Same(a.Actor)) && !t.Appeals.Any(a => Same(a.Account))
                    && !tables.Any(m => Same(m.Player0) || Same(m.Player1) || Same(m.ConfirmedBy))) continue;
                if (t.Status is not ("completed" or "cancelled" or "rejected")) return -1;

                // 赛事内需要一个稳定的席位编号以重算排名。超过最大账号长度，不能被新账号认领。
                var seat = "已注销-" + Guid.NewGuid().ToString("N");
                if (Same(t.Owner)) { t.Owner = seat; t.OwnerName = Anonymous; }
                if (Same(t.Champion)) t.Champion = seat;
                t.Managers.RemoveAll(Same);
                t.Judges.RemoveAll(Same);
                if (entrant >= 0)
                {
                    var old = t.Entrants[entrant];
                    t.Entrants[entrant] = new TournamentEntrant
                    {
                        Account = seat, Name = Anonymous, Status = old.Status, Order = old.Order,
                        CheckedIn = old.CheckedIn, RegisteredAt = old.RegisteredAt,
                        MissedRounds = old.MissedRounds, LeftAt = old.LeftAt,
                    };
                }
                foreach (var table in tables)
                {
                    if (Same(table.Player0)) table.Player0 = seat;
                    if (Same(table.Player1)) table.Player1 = seat;
                    if (Same(table.ConfirmedBy)) table.ConfirmedBy = seat;
                }
                foreach (var appeal in t.Appeals.Where(a => Same(a.Account)))
                {
                    appeal.Account = seat;
                    appeal.Description = appeal.Resolution = "";
                }
                t.Audit = t.Audit.Select(a => Same(a.Actor) || a.Detail.Contains(account, StringComparison.OrdinalIgnoreCase)
                    ? a with { Actor = Same(a.Actor) ? seat : a.Actor, Detail = "" } : a).ToList();
                t.Revision++;
                changes.Add(t);
            }
        }
        foreach (var t in changes)
            if (Execute(db, tx, "UPDATE events.tournaments SET revision=$revision,document=$document WHERE id=$id AND revision=$old",
                ("revision", t.Revision), ("old", t.Revision - 1),
                ("document", JsonSerializer.Serialize(t, TournamentStore.JsonOptions)), ("id", t.Id)) != 1)
                throw new InvalidDataException("赛事版本不一致，延期处理。");
        foreach (var table in new[] { "tournament_subscriptions", "tournament_reminders" })
            if (HasTable(db, tx, "events", table))
                Execute(db, tx, $"DELETE FROM events.{table} WHERE account=$key OR account=$account COLLATE NOCASE",
                    ("key", account.ToUpperInvariant()), ("account", account));
        Execute(db, tx, """
            DELETE FROM events.tournament_commands WHERE actor=$key;
            DELETE FROM events.tournament_reputation WHERE account=$key OR account=$account COLLATE NOCASE;
            DELETE FROM events.tournament_reputation_ledger WHERE account=$key OR account=$account COLLATE NOCASE;
            """, ("key", account.ToUpperInvariant()), ("account", account));
        return changes.Count;
    }

    private static void AnonymizeReplays(SqliteConnection db, SqliteTransaction tx, string account, string root)
    {
        Execute(db, tx, """
            DELETE FROM replays.cloud_replays WHERE owner_account=$account;
            DELETE FROM replays.cloud_replay_mutations WHERE owner_account=$account;
            """, ("account", account));
        var views = new List<(string Replay, string Owner, string Path)>();
        using (var select = Command(db, tx, """
            SELECT replay_id,owner_account,payload_path FROM replays.cloud_replays WHERE opponent_account=$account
            """, ("account", account)))
        using (var rows = select.ExecuteReader())
            while (rows.Read()) views.Add((rows.GetString(0), rows.GetString(1), rows.GetString(2)));
        foreach (var (id, owner, path) in views)
        {
            var replacement = CloudReplayStore.AnonymizeOpponent(root, path, Anonymous);
            Execute(db, tx, """
                UPDATE replays.cloud_replays SET opponent_account=$seat,opponent_name=$name,payload_path=$path,
                    size_bytes=$size WHERE replay_id=$id AND owner_account=$owner
                """, ("seat", "已注销-" + Guid.NewGuid().ToString("N")), ("name", Anonymous),
                ("path", replacement.Path), ("size", replacement.Size), ("id", id), ("owner", owner));
        }
    }
}

public sealed partial class CloudReplayStore
{
    // 写入独立文件，事务只切换索引。回滚后仍可读取原件，启动时由既有孤立文件清理回收未引用的副本。
    internal static (string Path, long Size) AnonymizeOpponent(string root, string relative, string anonymous)
    {
        var payload = Path.Combine(root, "payload");
        var source = ResolveInside(payload, Path.GetFullPath(relative, root));
        if (new DirectoryInfo(payload).LinkTarget is not null || new FileInfo(source).LinkTarget is not null
            || new DirectoryInfo(Path.GetDirectoryName(source)!).LinkTarget is not null)
            throw new InvalidDataException("回放文件必须位于本地数据目录。");
        var document = ReadDocument(source);
        var redacted = JsonNode.Parse(document.GetRawText())!.AsObject();
        redacted["meta"]!["opponentName"] = anonymous;
        foreach (var frame in redacted["snapshots"]!.AsArray())
        {
            var opponent = frame!["opponent"]!;
            opponent["name"] = anonymous;
            opponent["equippedSeasonTitle"] = opponent["rankIdentity"] = opponent["championLeaderNumber"] = null;
            opponent["spriteMap"] = new JsonObject();
            frame["logLine"] = "";
            frame["logLines"] = new JsonArray();
            frame["logCardRefs"] = new JsonArray();
            frame["effectActivations"] = new JsonArray();
            frame["pendingPrompt"] = frame["drawRequestDescription"] = frame["lastAction"] = null;
            frame["actionPayload"] = "";
        }
        var target = ResolveInside(payload, $"{Guid.NewGuid():N}.json.gz");
        WriteDocumentAtomic(target, JsonSerializer.SerializeToElement(redacted, JsonOptions));
        return (Path.GetRelativePath(root, target).Replace('\\', '/'), new FileInfo(target).Length);
    }
}
