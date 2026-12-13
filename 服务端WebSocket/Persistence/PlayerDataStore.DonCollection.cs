namespace GrandUMI.Persistence;

public sealed partial class PlayerDataStore
{
    // 使用异画表的保留项，沿用开房、断线恢复和对局日志的卡组外观快照。值只允许本地款式编号。
    internal const string DonLineupKey = "DON!!";
    private const string DonPrefix = "/don/v1/";
    private static bool IsDonLineup(string? value)
        => value is { Length: 10 } && value.All(char.IsAsciiDigit);

    internal static string? ReadDonLineup(IReadOnlyDictionary<string, string> sprites)
    {
        if (!sprites.TryGetValue(DonLineupKey, out var value)
            || value is null || !value.StartsWith(DonPrefix, StringComparison.Ordinal)) return null;
        var lineup = value[DonPrefix.Length..];
        return IsDonLineup(lineup) ? lineup : null;
    }

    public PlayerDataSnapshot BindDonLineup(string account, string deckName, string? lineup)
    {
        if (lineup != "" && !IsDonLineup(lineup))
            throw new PlayerDataValidationException("请为十个位置选择有效的咚卡外观。");
        using var connection = OpenConnection();
        using var transaction = connection.BeginTransaction();
        var playerId = RequirePlayerId(connection, transaction, account);
        var deck = LoadStoredDeck(connection, transaction, playerId, ValidateDeckName(deckName))
            ?? throw new PlayerDataValidationException("卡组不存在，请重新选择。");
        // 仅修改数据库当前版本的外观，避免旧页面回写整套卡组。
        if (lineup == "") deck.SpriteMap.Remove(DonLineupKey);
        else deck.SpriteMap[DonLineupKey] = DonPrefix + lineup;
        UpsertDeck(connection, transaction, playerId, deck);
        var snapshot = LoadSnapshot(connection, transaction, playerId);
        transaction.Commit();
        return snapshot;
    }
}
