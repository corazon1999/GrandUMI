using System.Security.Cryptography;
using GrandUMI.Cards;
using GrandUMI.Effects.Rules;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Game.Tournaments;

// 这里仅保留可公开的规则。口令凭据和个人订阅独立存放，不进入赛事快照。
public sealed class TournamentEventRules
{
    public bool RequiresCode { get; set; }
    public string[] BannedLeaders { get; set; } = [];
    public string[] AllowedLeaders { get; set; } = [];
    public bool HideLeaders { get; set; }
    public bool AutoStart { get; set; }
    public string? StartFailure { get; set; }
}

public sealed partial class TournamentCommand
{
    public string? EntryCode { get; set; }
    public bool ClearEntryCode { get; set; }
    public string[]? BannedLeaders { get; set; }
    public string[]? AllowedLeaders { get; set; }
    public bool? HideLeaders { get; set; }
    public bool? AutoStart { get; set; }
    internal bool AutomaticStart { get; set; }
}

public sealed partial class TournamentStore
{
    private static void InitializeEventTables(SqliteConnection connection)
    {
        using var command = connection.CreateCommand();
        command.CommandText = """
            CREATE TABLE IF NOT EXISTS tournament_codes (
              tournament_id TEXT PRIMARY KEY, salt BLOB NOT NULL, digest BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS tournament_subscriptions (
              tournament_id TEXT NOT NULL, account TEXT NOT NULL, contact_hash TEXT NOT NULL, consent_at INTEGER NOT NULL,
              PRIMARY KEY(tournament_id,account));
            CREATE TABLE IF NOT EXISTS tournament_reminders (
              tournament_id TEXT NOT NULL, account TEXT NOT NULL, event_key TEXT NOT NULL, channel TEXT NOT NULL,
              attempts INTEGER NOT NULL, next_at INTEGER NOT NULL, delivered INTEGER NOT NULL,
              PRIMARY KEY(tournament_id,account,event_key,channel));
            """;
        command.ExecuteNonQuery();
    }

    private sealed record EventCode(byte[] Salt, byte[] Digest);

    // 慢哈希放在写事务外。提交时再对比库中的摘要，防止并发修改口令后仍凭旧口令报名。
    private EventCode? PrepareEventCode(TournamentCommand request)
    {
        if (request.Action is not ("apply" or "edit" or "register") || string.IsNullOrEmpty(request.EntryCode)) return null;
        var value = request.EntryCode.Trim();
        Require(value.Length is >= 4 and <= 64 && !value.Any(char.IsControl), "报名口令须为 4 至 64 个字符。");
        byte[] salt;
        if (request.Action == "register")
        {
            using var connection = Open();
            using var command = connection.CreateCommand();
            command.CommandText = "SELECT salt FROM tournament_codes WHERE tournament_id=$id";
            command.Parameters.AddWithValue("$id", request.Id);
            if (command.ExecuteScalar() is not byte[] saved) return null;
            salt = saved;
        }
        else salt = RandomNumberGenerator.GetBytes(16);
        return new(salt, Rfc2898DeriveBytes.Pbkdf2(value, salt, 210_000, HashAlgorithmName.SHA512, 32));
    }

    private static void VerifyEventCode(SqliteConnection connection, SqliteTransaction tx, Tournament t, EventCode? code)
    {
        if (!t.EventRules.RequiresCode) return;
        using var command = connection.CreateCommand();
        command.Transaction = tx;
        command.CommandText = "SELECT digest FROM tournament_codes WHERE tournament_id=$id";
        command.Parameters.AddWithValue("$id", t.Id);
        Require(code is not null && command.ExecuteScalar() is byte[] expected &&
            CryptographicOperations.FixedTimeEquals(code.Digest, expected), "请填写正确的报名口令。");
    }

    private static string[] NormalizeLeaders(string[] numbers)
    {
        Require(numbers.Length <= 512, "每份领航名单最多填写 512 个卡号。");
        var leaders = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var number in numbers)
        {
            var key = number?.Trim().ToUpperInvariant() ?? "";
            Require(key.Length is > 0 and <= 20 && CardRulesetManager.Current.FindCard(key)?.Kind == CardKind.Leader,
                "请检查领航名单，须填写有效的领航卡号。");
            leaders.Add(key);
        }
        return leaders.ToArray();
    }

    private static void ConfigureEventRules(SqliteConnection connection, SqliteTransaction tx, Tournament t,
        TournamentCommand r, EventCode? code)
    {
        var rules = t.EventRules;
        var banned = r.BannedLeaders is null ? rules.BannedLeaders : NormalizeLeaders(r.BannedLeaders);
        var allowed = r.AllowedLeaders is null ? rules.AllowedLeaders : NormalizeLeaders(r.AllowedLeaders);
        Require(!banned.Intersect(allowed).Any(), "同一张领航不能同时列入禁用和限定名单。");
        if (t.Entrants.Count > 0)
        {
            Require(banned.SequenceEqual(rules.BannedLeaders) && allowed.SequenceEqual(rules.AllowedLeaders),
                "已有选手报名，不能更改本场领航名单。");
            Require(!rules.HideLeaders || r.HideLeaders != false, "已有选手报名，开赛前不能解除领航隐藏。");
        }
        rules.BannedLeaders = banned;
        rules.AllowedLeaders = allowed;
        rules.AutoStart = r.AutoStart ?? rules.AutoStart;
        rules.StartFailure = null;
        rules.HideLeaders = r.HideLeaders ?? rules.HideLeaders;
        if (code is null && !r.ClearEntryCode) return;
        Require(!r.ClearEntryCode || code is null, "更换和移除报名口令只能选择一项。");
        using var command = connection.CreateCommand();
        command.Transaction = tx;
        command.Parameters.AddWithValue("$id", t.Id);
        command.CommandText = "DELETE FROM tournament_codes WHERE tournament_id=$id";
        if (code is not null)
        {
            command.CommandText = """
                INSERT INTO tournament_codes(tournament_id,salt,digest) VALUES($id,$salt,$digest)
                ON CONFLICT(tournament_id) DO UPDATE SET salt=$salt,digest=$digest
                """;
            command.Parameters.AddWithValue("$salt", code.Salt);
            command.Parameters.AddWithValue("$digest", code.Digest);
        }
        command.ExecuteNonQuery();
        rules.RequiresCode = code is not null;
    }

    private static void RequireEligibleLeader(Tournament t, string leader)
    {
        var key = leader.Trim().ToUpperInvariant();
        Require(!t.EventRules.BannedLeaders.Contains(key), "所选领航已被本场赛事禁用。");
        Require(t.EventRules.AllowedLeaders.Length == 0 || t.EventRules.AllowedLeaders.Contains(key),
            "请选择本场限定名单中的领航。");
    }

    // 版本号把卡组复核和写入绑定在同一份名单上。改期、手动开赛或名单变化均使旧巡检失效。
    internal Tournament? TryScheduledStart(Tournament snapshot, long now, Action<Tournament> validateDecks)
    {
        if (snapshot.Status != "approved" || !snapshot.EventRules.AutoStart || snapshot.EventRules.StartFailure is not null ||
            snapshot.CurrentRound is not null || now < snapshot.StartsAt) return null;
        try
        {
            validateDecks(snapshot);
            var request = new TournamentCommand
            {
                Action = "openRound", Id = snapshot.Id, Revision = snapshot.Revision,
                ConfirmStart = true, AutomaticStart = true, RequestId = Guid.NewGuid().ToString("N"),
            };
            return Execute(snapshot.Owner, snapshot.OwnerName, false, request, now: now);
        }
        catch (InvalidOperationException ex)
        {
            // 条件不满足时只记录一次，等待主办方处理。不能反复打扰或在很久以后突然开赛。
            Tournament? failed = null;
            SystemUpdate(snapshot.Id, current =>
            {
                if (current.Revision != snapshot.Revision || current.Status != "approved") return false;
                current.EventRules.StartFailure = ex.Message;
                current.Audit.Add(new(now, "system", "scheduleStartFailed", ex.Message));
                failed = current;
                return true;
            });
            return failed;
        }
    }
}
