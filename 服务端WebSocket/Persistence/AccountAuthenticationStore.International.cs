using System.Net.Mail;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Persistence;

internal sealed record InternationalSession(string Account, string AuthToken);
internal sealed record RegistrationMail(string DeliveryKey, string? VerificationToken);

public sealed partial class AccountAuthenticationStore
{
    private const string LegacyQqOwner = """
        SELECT b.account_key FROM shared_account_qq_bindings b
        WHERE b.qq=$qq AND NOT EXISTS (
            SELECT 1 FROM shared_international_accounts i WHERE i.account_key=b.account_key
        )
        """;

    internal static string? NormalizeInternationalEmail(string? email)
    {
        var address = email?.Trim();
        if (address is null || address.Length > 254
            || !MailAddress.TryCreate(address, out var parsed)
            || !string.Equals(address, parsed.Address, StringComparison.Ordinal)
            || !parsed.Host.Contains('.'))
            return null;
        return address.ToUpperInvariant();
    }

    internal string? ResolveSignInAccount(string input, string scope)
    {
        using var connection = _accounts.OpenConnection();
        return ResolveSignInAccount(connection, null, input, scope);
    }

    private static string? ResolveSignInAccount(
        SqliteConnection connection, SqliteTransaction? transaction, string input, string scope)
    {
        var emailKey = NormalizeInternationalEmail(input);
        if (emailKey is null) return input;
        // 历史账号可能含有 @，原有账号名优先于新增的邮箱别名。
        if (input.Trim().Length <= PlayerDataStore.MaxAccountLength
            && FindAccount(connection, transaction, NormalizeAccount(input).ToUpperInvariant()) is { } original)
            return original.Account;
        // 已注册邮箱优先。即使该邮箱只用于 Google 登录，也不得转指另一账号的 QQ 绑定。
        using var command = InternationalCommand(connection, transaction, $"""
            WITH registered AS (
                SELECT account_key, google_subject FROM shared_international_accounts
                WHERE scope=$scope AND email_key=$email
            )
            SELECT a.account FROM shared_accounts a
            WHERE a.account_key=COALESCE((SELECT account_key FROM registered), ({LegacyQqOwner}))
              AND NOT EXISTS (SELECT 1 FROM registered WHERE google_subject IS NOT NULL);
            """, scope);
        command.Parameters.AddWithValue("$email", emailKey);
        command.Parameters.AddWithValue("$qq", (object?)QqNumberFromEmail(emailKey) ?? DBNull.Value);
        return command.ExecuteScalar() as string;
    }

    private static string? QqNumberFromEmail(string emailKey)
    {
        const string suffix = "@QQ.COM";
        if (!emailKey.EndsWith(suffix, StringComparison.Ordinal)) return null;
        var number = emailKey[..^suffix.Length];
        return number.Length is >= 5 and <= 12 && number.All(char.IsAsciiDigit) ? number : null;
    }

    internal RegistrationMail? BeginInternationalEmailRegistration(string scope, string emailKey)
    {
        var token = CreateToken();
        var hash = HashToken(token);
        var now = Now();
        using var connection = _accounts.OpenConnection();
        using var transaction = connection.BeginTransaction(deferred: false);
        using var command = InternationalCommand(connection, transaction, $"""
            DELETE FROM shared_international_email_challenges WHERE expires_at<=$now;
            INSERT INTO shared_international_email_challenges(scope,email_key,token_hash,sent_at,expires_at)
            VALUES ($scope,$email,CASE WHEN EXISTS (
                SELECT 1 FROM shared_international_accounts WHERE scope=$scope AND email_key=$email
            ) OR EXISTS ({LegacyQqOwner}) THEN 'notice:' || $hash ELSE $hash END,$now,$expires)
            ON CONFLICT(scope,email_key) DO UPDATE SET
                token_hash=excluded.token_hash, sent_at=excluded.sent_at, expires_at=excluded.expires_at
            WHERE shared_international_email_challenges.sent_at<=$resendAfter
            RETURNING token_hash;
            """, scope);
        command.Parameters.AddWithValue("$email", emailKey);
        command.Parameters.AddWithValue("$qq", (object?)QqNumberFromEmail(emailKey) ?? DBNull.Value);
        command.Parameters.AddWithValue("$hash", hash);
        command.Parameters.AddWithValue("$now", now);
        command.Parameters.AddWithValue("$resendAfter", now - 120_000);
        command.Parameters.AddWithValue("$expires", now + 1_800_000);
        // 登录指引只占用重发冷却；带前缀的投递标识无法匹配任何注册链接的哈希。
        var deliveryKey = command.ExecuteScalar() as string;
        transaction.Commit();
        return deliveryKey is null ? null : new RegistrationMail(deliveryKey, deliveryKey == hash ? token : null);
    }

    internal void CancelInternationalEmailRegistration(string scope, string deliveryKey)
    {
        using var connection = _accounts.OpenConnection();
        using var command = InternationalCommand(connection, null, """
            DELETE FROM shared_international_email_challenges WHERE scope=$scope AND token_hash=$hash;
            """, scope);
        command.Parameters.AddWithValue("$hash", deliveryKey);
        command.ExecuteNonQuery();
    }

    internal InternationalSession RegisterInternationalEmail(string scope, string token, string requestedAccount, string password)
    {
        if (!IsInternationalToken(token))
            throw new PlayerDataValidationException("邮箱验证链接无效或已过期。");
        var account = NormalizeAccount(requestedAccount);
        if (account.Contains('@') || AdministratorPolicy.IsAuthorized(account) || _fixedTestAccounts?.Contains(account) == true)
            throw new PlayerDataValidationException("该账号名不可用，请换一个账号名。");
        if (ValidatePassword(password) is { } invalidPassword)
            throw new PlayerDataValidationException(invalidPassword);

        var key = account.ToUpperInvariant();
        var hash = HashToken(token);
        using var connection = _accounts.OpenConnection();
        if (ReadEmailChallenge(connection, null, scope, hash) is null)
            throw new PlayerDataValidationException("邮箱验证链接无效或已过期。");
        var passwordHash = _passwordHasher.HashPassword(account, password);

        using var transaction = connection.BeginTransaction(deferred: false);
        var emailKey = ReadEmailChallenge(connection, transaction, scope, hash)
            ?? throw new PlayerDataValidationException("邮箱验证链接无效或已过期。");
        if (FindAccount(connection, transaction, key) is not null)
            throw new PlayerDataValidationException("该账号名不可用，请换一个账号名。");
        if (FindInternationalAccount(connection, transaction, scope, emailKey, null) is not null)
            throw new PlayerDataValidationException("该邮箱已注册，请使用原登录方式。");
        using (var reservedQq = connection.CreateCommand())
        {
            reservedQq.Transaction = transaction;
            reservedQq.CommandText = LegacyQqOwner;
            reservedQq.Parameters.AddWithValue("$qq", (object?)QqNumberFromEmail(emailKey) ?? DBNull.Value);
            if (reservedQq.ExecuteScalar() is not null)
                throw new PlayerDataValidationException("该邮箱已用于登录，请使用已有账号。");
        }

        InsertAccount(connection, transaction, key, account, Now());
        InsertCredential(connection, transaction, key, passwordHash);
        InsertInternationalAccount(connection, transaction, scope, key, emailKey);
        using var consume = InternationalCommand(connection, transaction, """
            DELETE FROM shared_international_email_challenges WHERE scope=$scope AND token_hash=$hash;
            """, scope);
        consume.Parameters.AddWithValue("$hash", hash);
        consume.ExecuteNonQuery();
        var session = IssueSession(connection, transaction, key);
        transaction.Commit();
        return new InternationalSession(account, session);
    }

    internal string CreateGoogleSignInTicket(string scope, string subject)
    {
        if (subject.Length is < 1 or > 255)
            throw new PlayerDataValidationException("Google 登录资料无效。");

        using var connection = _accounts.OpenConnection();
        using var transaction = connection.BeginTransaction(deferred: false);
        var key = FindInternationalAccount(connection, transaction, scope, null, subject)
            ?? throw new PlayerDataValidationException("请通过邮箱验证创建账号。");

        var token = CreateToken();
        var now = Now();
        using var ticket = InternationalCommand(connection, transaction, """
            DELETE FROM shared_international_google_tickets WHERE expires_at<=$now;
            INSERT INTO shared_international_google_tickets(token_hash,account_key,scope,expires_at)
            VALUES($hash,$key,$scope,$expires);
            """, scope);
        ticket.Parameters.AddWithValue("$hash", HashToken(token));
        ticket.Parameters.AddWithValue("$key", key);
        ticket.Parameters.AddWithValue("$now", now);
        ticket.Parameters.AddWithValue("$expires", now + 180_000);
        ticket.ExecuteNonQuery();
        transaction.Commit();
        return token;
    }

    internal InternationalSession? RedeemGoogleSignInTicket(string scope, string? token)
    {
        if (!IsInternationalToken(token)) return null;
        using var connection = _accounts.OpenConnection();
        using var transaction = connection.BeginTransaction(deferred: false);
        using var command = InternationalCommand(connection, transaction, """
            DELETE FROM shared_international_google_tickets
            WHERE scope=$scope AND token_hash=$hash AND expires_at>$now
            RETURNING account_key;
            """, scope);
        command.Parameters.AddWithValue("$hash", HashToken(token!));
        command.Parameters.AddWithValue("$now", Now());
        if (command.ExecuteScalar() is not string key) return null;
        var identity = FindAccount(connection, transaction, key);
        if (identity is null) return null;
        TouchLogin(connection, transaction, key);
        var session = IssueSession(connection, transaction, key);
        transaction.Commit();
        return new InternationalSession(identity.Value.Account, session);
    }

    private static bool IsInternationalToken(string? token)
        => token is { Length: 43 } && token.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    private static string? ReadEmailChallenge(SqliteConnection connection, SqliteTransaction? transaction, string scope, string hash)
    {
        using var command = InternationalCommand(connection, transaction, """
            SELECT email_key FROM shared_international_email_challenges
            WHERE scope=$scope AND token_hash=$hash AND expires_at>$now;
            """, scope);
        command.Parameters.AddWithValue("$hash", hash);
        command.Parameters.AddWithValue("$now", Now());
        return command.ExecuteScalar() as string;
    }

    private static string? FindInternationalAccount(
        SqliteConnection connection, SqliteTransaction? transaction, string scope, string? emailKey, string? subject)
    {
        using var command = InternationalCommand(connection, transaction, """
            SELECT account_key FROM shared_international_accounts
            WHERE scope=$scope AND (email_key=$email OR google_subject=$subject);
            """, scope);
        command.Parameters.AddWithValue("$email", (object?)emailKey ?? DBNull.Value);
        command.Parameters.AddWithValue("$subject", (object?)subject ?? DBNull.Value);
        return command.ExecuteScalar() as string;
    }

    private static void InsertAccount(SqliteConnection connection, SqliteTransaction transaction, string key, string account, long now)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO shared_accounts(account_key,account,display_name,created_at,updated_at,last_login_at)
            VALUES($key,$account,$account,$now,$now,$now);
            """;
        command.Parameters.AddWithValue("$key", key);
        command.Parameters.AddWithValue("$account", account);
        command.Parameters.AddWithValue("$now", now);
        command.ExecuteNonQuery();
    }

    private static void InsertInternationalAccount(
        SqliteConnection connection, SqliteTransaction transaction, string scope, string key, string emailKey)
    {
        using var command = InternationalCommand(connection, transaction, """
            INSERT INTO shared_international_accounts(account_key,scope,email_key)
            VALUES($key,$scope,$email);
            """, scope);
        command.Parameters.AddWithValue("$key", key);
        command.Parameters.AddWithValue("$email", emailKey);
        command.ExecuteNonQuery();
    }

    private static SqliteCommand InternationalCommand(
        SqliteConnection connection, SqliteTransaction? transaction, string sql, string scope)
    {
        var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = sql;
        command.Parameters.AddWithValue("$scope", scope);
        return command;
    }
}
