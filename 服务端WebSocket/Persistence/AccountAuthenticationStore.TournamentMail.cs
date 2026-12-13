using System.Security.Cryptography;
using System.Text;

namespace GrandUMI.Persistence;

internal sealed record TournamentMailContact(string Address, string Fingerprint);

public sealed partial class AccountAuthenticationStore
{
    // 与找回密码使用同一份已验证收件地址。绑定变化后必须重新授权，不能把提醒转寄到新地址。
    internal TournamentMailContact? ReadTournamentMailContact(string scope, string account)
    {
        var key = NormalizeAccount(account).ToUpperInvariant();
        if (_fixedTestAccounts?.Contains(key) == true) return null;
        using var connection = _accounts.OpenConnection();
        using var command = InternationalCommand(connection, null, $"""
            SELECT destination,binding_revision FROM ({RecoveryContacts}) WHERE account_key=$key
            """, scope);
        command.Parameters.AddWithValue("$key", key);
        using var row = command.ExecuteReader();
        if (!row.Read() || row.IsDBNull(0) || NormalizeInternationalEmail(row.GetString(0)) is not { } address) return null;
        var fingerprint = SHA256.HashData(Encoding.UTF8.GetBytes($"{scope}\n{key}\n{address}\n{row.GetValue(1)}"));
        return new(row.GetString(0), Convert.ToHexString(fingerprint));
    }
}
