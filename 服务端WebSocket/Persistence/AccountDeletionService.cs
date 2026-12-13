using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Persistence;

internal sealed record AccountDeletionCommand(
    string RequestId, string Action, string Account, string? Mode = null, string? Revision = null,
    string? CurrentPassword = null, string? Confirmation = null, bool Accepted = false);

internal sealed record AccountDeletionReply(
    bool Result, string Message, string Mode = "disabled", string State = "disabled",
    string? Revision = null, long? DueAt = null, long ServerNow = 0);

/// <summary>按登录主体维护申请。演练只使用独立固定账号的只读凭证与进程内申请表。</summary>
internal sealed partial class AccountDeletionService : IDisposable
{
    private readonly string _credentialPath;
    private readonly FixedTestAccounts? _fixed;
    private readonly TimeProvider _clock;
    private readonly SqliteConnection? _memory;
    private readonly object _gate = new();
    private readonly PasswordHasher<string> _hasher = new();
    private string Mode => _fixed is null ? "standalone" : "rehearsal";
    private const long CooldownMs = 86_400_000;
    private const long RehearsalMs = 30_000;
    private const string Schema = """
        CREATE TABLE IF NOT EXISTS account_deletion_requests (
            account_key TEXT PRIMARY KEY,
            revision TEXT NOT NULL UNIQUE,
            state TEXT NOT NULL CHECK(state IN ('idle','pending','cancelled','completed','invalidated')),
            due_at INTEGER, credential_stamp TEXT,
            last_request TEXT, last_action TEXT
        );
        CREATE TABLE IF NOT EXISTS account_deletion_receipts (
            revision TEXT PRIMARY KEY, completed_at INTEGER NOT NULL, matches INTEGER NOT NULL, tournaments INTEGER NOT NULL
        );
        """;

    private AccountDeletionService(string credentialPath, FixedTestAccounts? fixedAccounts, TimeProvider? clock)
    {
        _credentialPath = credentialPath;
        _fixed = fixedAccounts;
        _clock = clock ?? TimeProvider.System;
        if (fixedAccounts is null) return;
        _memory = new SqliteConnection("Data Source=:memory:;Pooling=False");
        _memory.Open();
        Execute(_memory, null, Schema);
    }

    public void Dispose() => _memory?.Dispose();

    // FixedTestAccounts 本身只允许在指定测试节点创建，并检查与共享库分离且账号无冲突。
    internal static AccountDeletionService? ForRehearsal(FixedTestAccounts? fixedAccounts, TimeProvider? clock = null)
        => fixedAccounts is null ? null : new(fixedAccounts.DatabasePath, fixedAccounts, clock);

    internal static AccountDeletionService? ForStandalone(
        string players, string accounts, SingleWriterLease? lease,
        Func<string, string?>? read = null, TimeProvider? clock = null)
    {
        read ??= Environment.GetEnvironmentVariable;
        var root = read("GRANDUMI_DATA_DIR");
        if (read("GRANDUMI_ACCOUNT_DELETION") != "standalone"
            || read("GRANDUMI_NODE_ID") != "local-standalone"
            || string.IsNullOrWhiteSpace(root) || !Path.IsPathFullyQualified(root) || lease is null
            || !string.Equals(Path.GetFullPath(players), Path.GetFullPath(accounts), StringComparison.Ordinal)
            || Path.GetFullPath(players) != Path.GetFullPath(Path.Combine(root, "players.db"))
            || lease.LeasePath != Path.GetFullPath(Path.Combine(root, ".grandumi-writer.lock")))
            return null;

        // 即使共享库当前回退到了本地，也禁止销号。相关库必须全部使用该单机目录的默认路径。
        string[] overrides = ["ACCOUNT_DB", "ACCOUNT_DB_ACTIVATION_MARKER", "ACCOUNT_DB_PREPARED_MARKER",
            "ACCOUNT_DB_ALLOW_LOCAL_FALLBACK", "FIXED_TEST_ACCOUNTS", "RANKED_DB", "RANKED_WILD_DB",
            "PERSIST_DIR", "LEADER_STATS_READ_PATH", "ONLINE_PLAYER_HISTORY_READ_PATH"];
        if (overrides.Any(key => !string.IsNullOrWhiteSpace(read("GRANDUMI_" + key)))) return null;
        if (new DirectoryInfo(root).LinkTarget is not null || new FileInfo(players).LinkTarget is not null
            || new DirectoryInfo(Path.Combine(root, "CloudReplays")).LinkTarget is not null) return null;
        return new(Path.GetFullPath(players), null, clock);
    }

    private SqliteConnection OpenCredentials(bool readOnly)
    {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = _credentialPath, Pooling = false, ForeignKeys = true,
            Mode = readOnly ? SqliteOpenMode.ReadOnly : SqliteOpenMode.ReadWrite, DefaultTimeout = 3,
        }.ToString());
        connection.Open();
        return connection;
    }

    private static SqliteCommand Command(SqliteConnection db, SqliteTransaction? tx, string sql,
        params (string Name, object? Value)[] args)
    {
        var command = db.CreateCommand();
        command.Transaction = tx;
        command.CommandText = sql;
        foreach (var (name, value) in args) command.Parameters.AddWithValue("$" + name, value ?? DBNull.Value);
        return command;
    }

    private static int Execute(SqliteConnection db, SqliteTransaction? tx, string sql,
        params (string Name, object? Value)[] args)
    {
        using var command = Command(db, tx, sql, args);
        return command.ExecuteNonQuery();
    }

    private static string? PasswordHash(SqliteConnection db, SqliteTransaction? tx, string key)
    {
        using var query = Command(db, tx,
            "SELECT password_hash FROM shared_player_credentials WHERE account_key=$key", ("key", key));
        return query.ExecuteScalar() as string;
    }

    private static string Digest(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    private sealed record Request(string Revision, string State, long? DueAt, string? Stamp, string? LastId, string? Action);

    private static Request Read(SqliteConnection db, SqliteTransaction tx, string key)
    {
        using var query = Command(db, tx, """
            SELECT revision,state,due_at,credential_stamp,last_request,last_action
            FROM account_deletion_requests WHERE account_key=$key
            """, ("key", key));
        using var row = query.ExecuteReader();
        if (!row.Read()) throw new InvalidOperationException("注销申请不存在。");
        return new(row.GetString(0), row.GetString(1), row.IsDBNull(2) ? null : row.GetInt64(2),
            row[3] as string, row[4] as string, row[5] as string);
    }

    private static void Save(SqliteConnection db, SqliteTransaction tx, string key, string state,
        long? due = null, string? stamp = null, AccountDeletionCommand? request = null)
        => Execute(db, tx, """
            UPDATE account_deletion_requests SET revision=$revision,state=$state,due_at=$due,
                credential_stamp=$stamp,last_request=$id,last_action=$action WHERE account_key=$key
            """, ("revision", Guid.NewGuid().ToString("N")), ("state", state), ("due", due),
            ("stamp", stamp), ("id", request?.RequestId), ("action", request?.Action), ("key", key));

    internal AccountDeletionReply Handle(string account, AccountDeletionCommand request, Func<bool> isCurrent)
    {
        if (!isCurrent() || string.IsNullOrWhiteSpace(account) || account != request.Account
            || AdministratorPolicy.IsAuthorized(account))
            return new(false, "只能操作当前登录的普通玩家账号。");
        if (_fixed is not null && !_fixed.Contains(account))
            return new(false, "共享账号禁止在本环境注销。仅固定测试账号可演练。");
        if (request.Action is not ("status" or "apply" or "cancel") || !Guid.TryParseExact(request.RequestId, "N", out _))
            return new(false, "注销请求无效，请重新打开设置。");

        var key = account.ToUpperInvariant();
        var changing = request.Action != "status";
        string? hash = null;
        if (changing)
        {
            if (request.Mode != Mode || string.IsNullOrEmpty(request.Revision))
                return new(false, "环境或申请状态已变更，请刷新。");
            var phrase = _fixed is null ? "确认注销" : "确认演练";
            if (request.Action == "apply" && (!request.Accepted || request.Confirmation != phrase))
                return new(false, $"请阅读并确认后果，再输入“{phrase}”。");
            if (request.CurrentPassword is not { Length: > 0 and <= AccountAuthenticationStore.MaxPasswordLength })
                return new(false, "请重新输入当前登录密码。");
            using var credentials = OpenCredentials(readOnly: true);
            hash = PasswordHash(credentials, null, key);
            if (hash is null || _hasher.VerifyHashedPassword(account, hash, request.CurrentPassword) == PasswordVerificationResult.Failed)
                return new(false, "当前密码验证失败。");
        }

        // 昂贵的密码校验在写事务之外完成。立即事务内复核凭证和当前会话，再校验申请版本。
        lock (_gate)
        {
            using var local = _fixed is null ? OpenCredentials(readOnly: false) : null;
            var db = local ?? _memory!;
            using var tx = db.BeginTransaction(deferred: false);
            if (!isCurrent()) return new(false, "登录状态已改变，请重新登录。");
            if (local is not null)
            {
                Execute(db, tx, Schema);
                var latest = PasswordHash(db, tx, key);
                if (latest is null || changing && latest != hash)
                    return new(false, "密码未设置或已变更，请重新登录。");
                hash = latest;
            }

            var now = _clock.GetUtcNow().ToUnixTimeMilliseconds();
            Execute(db, tx, """
                INSERT OR IGNORE INTO account_deletion_requests(account_key,revision,state) VALUES($key,$revision,'idle')
                """, ("key", key), ("revision", Guid.NewGuid().ToString("N")));
            var row = Read(db, tx, key);
            if (row.State == "pending")
            {
                if (local is not null && row.Stamp != Digest(hash!))
                    Save(db, tx, key, "invalidated");
                else if (_fixed is not null && now >= row.DueAt)
                    Execute(db, tx, "UPDATE account_deletion_requests SET state='completed',due_at=NULL WHERE account_key=$key", ("key", key));
                row = Read(db, tx, key);
            }

            var ok = true;
            var message = "";
            if (changing && (request.RequestId != row.LastId || request.Action != row.Action))
            {
                if (request.Revision != row.Revision || request.RequestId == row.LastId
                    || (row.State == "pending") != (request.Action == "cancel"))
                {
                    ok = false;
                    message = "申请状态已改变，请按最新状态操作。";
                }
                else if (request.Action == "cancel")
                    Save(db, tx, key, "cancelled", request: request);
                else
                    Save(db, tx, key, "pending", now + (_fixed is null ? CooldownMs : RehearsalMs),
                        _fixed is null ? Digest(hash!) : null, request);
                row = Read(db, tx, key);
            }

            if (!isCurrent()) return new(false, "当前会话已失效，操作已撤回。");
            tx.Commit();
            return new(ok, message, Mode, row.State, row.Revision, row.DueAt, now);
        }
    }
}
