using System.Net.Mail;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Persistence;

internal sealed record InternationalSession(string Account, string AuthToken);

public sealed partial class AccountAuthenticationStore
{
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
        var emailKey = NormalizeInternationalEmail(input);
        if (emailKey is null) return input;
        using var connection = _accounts.OpenConnection();
        // 历史账号可能含有 @，原有账号名优先于新增的邮箱别名。
        if (input.Trim().Length <= PlayerDataStore.MaxAccountLength
            && FindAccount(connection, null, NormalizeAccount(input).ToUpperInvariant()) is not null)
            return input;
        using var command = InternationalCommand(connection, null, """
            SELECT a.account FROM shared_international_accounts i
            JOIN shared_accounts a ON a.account_key=i.account_key
            WHERE i.scope=$scope AND i.email_key=$email AND i.google_subject IS NULL;
            """, scope);
        command.Parameters.AddWithValue("$email", emailKey);
        return command.ExecuteScalar() as string;
    }

    internal string? BeginInternationalEmailRegistration(string scope, string emailKey)
    {
        var token = CreateToken();
        var now = Now();
        using var connection = _accounts.OpenConnection();
        using var transaction = connection.BeginTransaction(deferred: false);
        using var command = InternationalCommand(connection, transaction, """
            DELETE FROM shared_international_email_challenges WHERE expires_at<=$now;
            INSERT INTO shared_international_email_challenges(scope,email_key,token_hash,sent_at,expires_at)
            SELECT $scope,$email,$hash,$now,$expires
            WHERE NOT EXISTS (
                SELECT 1 FROM shared_international_accounts WHERE scope=$scope AND email_key=$email
            )
            ON CONFLICT(scope,email_key) DO UPDATE SET
                token_hash=excluded.token_hash, sent_at=excluded.sent_at, expires_at=excluded.expires_at
            WHERE shared_international_email_challenges.sent_at<=$resendAfter
            RETURNING token_hash;
            """, scope);
        command.Parameters.AddWithValue("$email", emailKey);
        command.Parameters.AddWithValue("$hash", HashToken(token));
        command.Parameters.AddWithValue("$now", now);
        command.Parameters.AddWithValue("$resendAfter", now - 120_000);
        command.Parameters.AddWithValue("$expires", now + 1_800_000);
        var sent = command.ExecuteScalar() is not null;
        transaction.Commit();
        return sent ? token : null;
    }

    internal void CancelInternationalEmailRegistration(string scope, string token)
    {
        using var connection = _accounts.OpenConnection();
        using var command = InternationalCommand(connection, null, """
            DELETE FROM shared_international_email_challenges WHERE scope=$scope AND token_hash=$hash;
            """, scope);
        command.Parameters.AddWithValue("$hash", HashToken(token));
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

        InsertAccount(connection, transaction, key, account, Now());
        InsertCredential(connection, transaction, key, passwordHash);
        InsertInternationalAccount(connection, transaction, scope, key, emailKey, null);
        using var consume = InternationalCommand(connection, transaction, """
            DELETE FROM shared_international_email_challenges WHERE scope=$scope AND token_hash=$hash;
            """, scope);
        consume.Parameters.AddWithValue("$hash", hash);
        consume.ExecuteNonQuery();
        var session = IssueSession(connection, transaction, key);
        transaction.Commit();
        return new InternationalSession(account, session);
    }

    internal string CreateGoogleSignInTicket(string scope, string subject, string emailKey, bool mayEnroll)
    {
        if (subject.Length is < 1 or > 255)
            throw new PlayerDataValidationException("Google 登录资料无效。");

        using var connection = _accounts.OpenConnection();
        var generatedAccount = "G-" + Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(12));
        string? passwordHash = null;
        if (mayEnroll && FindInternationalAccount(connection, null, scope, null, subject) is null)
            passwordHash = _passwordHasher.HashPassword(generatedAccount, CreateToken());

        using var transaction = connection.BeginTransaction(deferred: false);
        var key = FindInternationalAccount(connection, transaction, scope, null, subject);
        if (key is null)
        {
            if (!mayEnroll || passwordHash is null)
                throw new PlayerDataValidationException("当前线路无法注册海外账号。");
            if (FindInternationalAccount(connection, transaction, scope, emailKey, null) is not null)
                throw new PlayerDataValidationException("该邮箱已注册，请使用原登录方式。");
            key = generatedAccount.ToUpperInvariant();
            InsertAccount(connection, transaction, key, generatedAccount, Now());
            // Google 账号已有不可猜测的凭证，旧客户端不能将它当成未设密的账号。
            InsertCredential(connection, transaction, key, passwordHash);
            InsertInternationalAccount(connection, transaction, scope, key, emailKey, subject);
        }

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
        SqliteConnection connection, SqliteTransaction transaction, string scope, string key, string emailKey, string? subject)
    {
        using var command = InternationalCommand(connection, transaction, """
            INSERT INTO shared_international_accounts(account_key,scope,email_key,google_subject)
            VALUES($key,$scope,$email,$subject);
            """, scope);
        command.Parameters.AddWithValue("$key", key);
        command.Parameters.AddWithValue("$email", emailKey);
        command.Parameters.AddWithValue("$subject", (object?)subject ?? DBNull.Value);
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
