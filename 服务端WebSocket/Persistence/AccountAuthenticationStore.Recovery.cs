namespace GrandUMI.Persistence;

internal sealed record RecoveryMail(string Address, string Token);

public sealed partial class AccountAuthenticationStore
{
    // 邮箱注册账号以验证过的注册邮箱为准。历史 QQ 绑定从库内计算收件地址。
    private const string RecoveryContacts = """
        SELECT account_key, email_key AS destination, NULL AS binding_revision
        FROM shared_international_accounts WHERE scope=$scope AND google_subject IS NULL
        UNION ALL
        SELECT b.account_key, b.qq || '@qq.com', b.revision
        FROM shared_account_qq_bindings b WHERE b.qq IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM shared_international_accounts i WHERE i.account_key=b.account_key
        )
        """;

    internal RecoveryMail? BeginPasswordRecovery(string scope, string contact)
    {
        var input = contact.Trim();
        var isQq = input.Length is >= 5 and <= 12 && input.All(char.IsAsciiDigit);
        var destination = isQq ? input + "@qq.com" : NormalizeInternationalEmail(input);
        if (destination is null) throw new PlayerDataValidationException("请输入注册邮箱或已绑定的 QQ 号。");

        using var connection = _accounts.OpenConnection();
        using var transaction = connection.BeginTransaction(deferred: false);
        using var lookup = InternationalCommand(connection, transaction, $"""
            SELECT account_key, destination, binding_revision FROM ({RecoveryContacts})
            WHERE destination=$address COLLATE NOCASE
              AND (binding_revision IS NOT NULL) = ($qq OR NOT EXISTS (
                  SELECT 1 FROM shared_international_accounts i
                  WHERE i.scope=$scope AND i.email_key=$address
              ));
            """, scope);
        lookup.Parameters.AddWithValue("$address", destination);
        lookup.Parameters.AddWithValue("$qq", isQq);
        using var row = lookup.ExecuteReader();
        if (!row.Read()) return null;
        var key = row.GetString(0);
        var address = row.GetString(1);
        var revision = row.GetValue(2);
        row.Close();
        if (_fixedTestAccounts?.Contains(key) == true) return null;

        var token = CreateToken();
        var now = Now();
        using var issue = InternationalCommand(connection, transaction, """
            DELETE FROM shared_password_recovery WHERE expires_at<=$now;
            INSERT INTO shared_password_recovery(scope,account_key,token_hash,destination,binding_revision,sent_at,expires_at)
            VALUES($scope,$key,$hash,$address,$revision,$now,$expires)
            ON CONFLICT(scope,account_key) DO UPDATE SET token_hash=excluded.token_hash,
                destination=excluded.destination,binding_revision=excluded.binding_revision,
                sent_at=excluded.sent_at,expires_at=excluded.expires_at
            WHERE shared_password_recovery.sent_at <= $resendAfter
            RETURNING account_key;
            """, scope);
        issue.Parameters.AddWithValue("$key", key);
        issue.Parameters.AddWithValue("$hash", HashToken(token));
        issue.Parameters.AddWithValue("$address", address);
        issue.Parameters.AddWithValue("$revision", revision);
        issue.Parameters.AddWithValue("$now", now);
        issue.Parameters.AddWithValue("$resendAfter", now - 120_000);
        issue.Parameters.AddWithValue("$expires", now + 1_800_000);
        var issued = issue.ExecuteScalar() is not null;
        transaction.Commit();
        return issued ? new RecoveryMail(address, token) : null;
    }

    internal void CancelPasswordRecovery(string scope, string token)
    {
        using var connection = _accounts.OpenConnection();
        using var cancel = InternationalCommand(connection, null,
            "DELETE FROM shared_password_recovery WHERE scope=$scope AND token_hash=$hash", scope);
        cancel.Parameters.AddWithValue("$hash", HashToken(token));
        cancel.ExecuteNonQuery();
    }

    internal void CompletePasswordRecovery(string scope, string token, string password)
    {
        const string invalid = "密码重置链接无效或已过期，请重新申请。";
        if (!IsInternationalToken(token)) throw new PlayerDataValidationException(invalid);
        if (ValidatePassword(password) is { } message) throw new PlayerDataValidationException(message);
        using var connection = _accounts.OpenConnection();
        using var verify = InternationalCommand(connection, null, $"""
            SELECT r.account_key FROM shared_password_recovery r JOIN ({RecoveryContacts}) c
              ON c.account_key=r.account_key AND c.destination=r.destination AND c.binding_revision IS r.binding_revision
            WHERE r.scope=$scope AND r.token_hash=$hash AND r.expires_at>$now;
            """, scope);
        verify.Parameters.AddWithValue("$hash", HashToken(token));
        verify.Parameters.AddWithValue("$now", Now());
        if (verify.ExecuteScalar() is not string key || _fixedTestAccounts?.Contains(key) == true)
            throw new PlayerDataValidationException(invalid);
        var passwordHash = _passwordHasher.HashPassword(key, password);

        // 慢哈希结束后在同一写事务内复核链接、当前绑定与密码版本，再撤销所有旧登录。
        using var transaction = connection.BeginTransaction(deferred: false);
        verify.Transaction = transaction;
        verify.Parameters["$now"].Value = Now();
        if (!Equals(verify.ExecuteScalar(), key)) throw new PlayerDataValidationException(invalid);
        var identity = FindAccount(connection, transaction, key) ?? throw new PlayerDataValidationException(invalid);
        if (identity.PasswordHash is null) InsertCredential(connection, transaction, key, passwordHash);
        else UpdateCredential(connection, transaction, key, passwordHash);
        DeleteSessions(connection, transaction, key);
        InsertSecurityEvent(connection, transaction, "password_recovered", identity.Account, revision: null);
        transaction.Commit();
    }
}
