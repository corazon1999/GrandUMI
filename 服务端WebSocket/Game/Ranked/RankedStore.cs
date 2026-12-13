using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Data.Sqlite;
using GrandUMI.Game.Stats;

namespace GrandUMI.Game.Ranked;

public enum RankedMode
{
    Standard,
    Wild,
}

internal enum RankedBountySettlementMode
{
    Enabled,
    FrozenAtSeasonOne,
    HuntersSeasonTwo,
    BountySeasonThree,
}

public static class ChatDecorationSlots
{
    public const string Opening = "opening";
    public const string Victory = "victory";

    public static readonly IReadOnlyList<string> All =
    [
        Opening,
        Victory,
    ];

    public static string? Normalize(string? value)
    {
        var normalized = value?.Trim().ToLowerInvariant();
        return normalized is not null && All.Contains(normalized, StringComparer.Ordinal) ? normalized : null;
    }
}

public sealed record ChatDecorationDefinition(
    string Id,
    string Name,
    string Text,
    string Rarity,
    string StyleToken,
    bool AvailableForPurchase = true)
{
    public long PriceBerries => ChatDecorationCatalog.PurchasePriceBerries;
}

public static class ChatDecorationCatalog
{
    public const long BerriesPerRankPoint = 100_000;
    public const long PurchasePriceBerries = 50_000_000;

    public static readonly IReadOnlyList<ChatDecorationDefinition> All =
    [
        // 历史占位条目只用于保留已购所有权、迁移和演出解析，不再上架。
        new("greeting-straw-hat", "草帽式问候", "嘿！来场痛快的对决吧！", "common", "sunset", false),
        new("greeting-sea-breeze", "海风招呼", "海风正好，愿我们旗鼓相当！", "rare", "tide", false),
        new("praise-fine-play", "漂亮一手", "漂亮！这手真有船长风范！", "common", "gold", false),
        new("praise-worthy-rival", "宿敌喝彩", "好牌！你值得我全力以赴！", "epic", "haki", false),
        new("thanks-crewmate", "伙伴谢意", "谢了，伙伴！这份情我记下了！", "common", "leaf", false),
        new("thanks-banquet", "宴会答谢", "多谢指教！打完一起开宴会吧！", "rare", "feast", false),
        new("surprise-seaquake", "海震惊叹", "什么？！连大海都被这一手震住了！", "rare", "shock", false),
        new("surprise-wanted", "悬赏震惊", "这操作……你的悬赏金要涨了！", "epic", "wanted", false),
        new("mistake-compass", "迷航道歉", "糟了，航向看错了！我的失误。", "common", "mist", false),
        new("mistake-captain", "船长失策", "船长也会失算，这回算我的！", "rare", "navy", false),
        new("threat-cannon", "炮火宣言", "当心了，下一轮炮火可不会留情！", "rare", "ember", false),
        new("threat-emperor", "皇者霸气", "准备好了吗？真正的风暴才刚开始！", "legendary", "emperor", false),
        new("quote-pirate-king-man", "海贼王宣言", "我是要成为海贼王的男人!", "legendary", "emperor"),
        new("quote-binks-laugh", "骷髅之歌", "哟嚯嚯嚯嚯嚯嚯嚯！", "epic", "feast"),
        new("quote-fated-meeting", "命运相遇", "我们的相遇是命运的安排！", "rare", "tide"),
        new("quote-end-the-war", "终结战争", "我是来结束这场战争的。", "legendary", "haki"),
        new("quote-strong-man", "强者相逢", "原来外面的世界里真的存在像你这样强大的男人。", "epic", "shock"),
        new("quote-surpass-me", "超越之约", "超越我吧。", "legendary", "navy"),
        new("quote-loved-until-end", "最后的爱", "谢谢大家，直到最后都一直爱着我。", "legendary", "ember"),
        new("quote-want-to-live", "生之呐喊", "我想活下去！", "legendary", "sunset"),
        new("quote-super", "超级改造", "SUPERRRRRRRRRR~。", "epic", "gold"),
        new("quote-what-king", "王者之问", "你要成为什么王？", "rare", "wanted"),
        new("quote-emperor-deputy", "四皇副手", "四皇的副手也值得一杀。", "epic", "haki"),
        new("quote-smallest-knife", "最小之刀", "这是我最小的刀了。", "epic", "navy"),
        new("quote-fortune-misfortune", "福祸相依", "福无双至，祸不单行。", "rare", "mist"),
        new("quote-forgive-lies", "谎言宽恕", "原谅女人谎言的，才是男人。", "rare", "sunset"),
        new("quote-dreams-never-end", "梦想不灭", "人的梦想，是不会结束的。", "legendary", "emperor"),
        new("quote-never-yield", "不屈之男", "要是向力量屈服，那还算什么男人。", "epic", "haki"),
        new("quote-protect-to-end", "守护到底", "想保护好的东西就好好保护到底。", "epic", "leaf"),
        new("quote-what-remains", "余下之物", "失去了就是失去了，想想你现在还剩下些什么。", "legendary", "tide"),
        new("quote-mans-duel", "男人决斗", "男人的决斗，不需要肤浅的掩护。", "rare", "ember"),
        new("quote-winner-justice", "胜者正义", "唯有胜者才是正义！", "legendary", "wanted"),
        new("quote-swordsman-shame", "剑士之耻", "背后的伤口，是剑士的耻辱。", "legendary", "shock"),
        new("quote-existence-no-sin", "存在无罪", "存在本身，从来不是罪。", "epic", "gold"),
        new("quote-will-of-d", "D族风暴", "D之一族终将再次掀起风暴", "legendary", "emperor"),
        new("quote-distant-future", "遥远未来", "看来你已经看见了比我更加遥远的未来", "legendary", "mist"),
        new("quote-still-practicing", "练习致歉", "抱歉，我还在练习中", "common", "mist"),
        new("quote-share-or-not", "分不分", "分不分", "common", "mist"),
    ];

    private static readonly IReadOnlyDictionary<string, ChatDecorationDefinition> ById =
        All.ToDictionary(item => item.Id, StringComparer.Ordinal);

    public static ChatDecorationDefinition? Find(string? id)
        => id is not null && ById.TryGetValue(id.Trim(), out var item) ? item : null;
}

public sealed record ChatDecorationExchangeItem(
    ChatDecorationDefinition Definition,
    bool Owned,
    bool AvailableForPurchase,
    IReadOnlyList<string> EquippedSlots);

public sealed record ChatDecorationExchangeSnapshot(
    string SeasonId,
    long BalanceBerries,
    IReadOnlyList<ChatDecorationExchangeItem> Items);

public sealed record ChatDecorationMutationResult(
    string Action,
    string RequestId,
    string Outcome,
    bool Succeeded,
    bool Replayed,
    ChatDecorationExchangeSnapshot Snapshot);

public sealed class ChatDecorationValidationException(string message) : Exception(message);

public sealed partial class RankedStore
{
    public const string ChatDecorationWalletMode = "season_peak_bounty";
    public const long MaxChatDecorationWalletBerries = 9_000_000_000_000_000;
    private const string PurchaseAction = "purchase";
    private const string EquipAction = "equip";
    private const string PurchasedOutcome = "purchased";
    private const string AlreadyOwnedOutcome = "already_owned";
    private const string InsufficientFundsOutcome = "insufficient_funds";
    private const string EquippedOutcome = "equipped";
    private const string AlreadyEquippedOutcome = "already_equipped";

    internal Action? BeforeChatDecorationMutationCommitForTesting { get; set; }

    private sealed record StoredChatDecorationOperation(
        string Action,
        string DecorationId,
        string? Slot,
        string Outcome);

    private sealed record CurrencyOperationRow(
        string AccountKey,
        string RequestId,
        string Action,
        string DecorationId,
        string? Slot,
        string Outcome,
        long PriceBerries,
        long BalanceAfterBerries,
        string CreatedAtUtc);

    private void InitializeChatDecorationExchangeSchema(SqliteConnection connection)
    {
        using var transaction = connection.BeginTransaction(deferred: false);
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = $"""
            CREATE TABLE IF NOT EXISTS rank_exchange_wallets (
                season_id          TEXT NOT NULL,
                account_key        TEXT NOT NULL,
                balance_berries    INTEGER NOT NULL
                    CHECK(balance_berries >= 0 AND balance_berries <= {MaxChatDecorationWalletBerries}),
                credited_peak_rank_points INTEGER NOT NULL
                    CHECK(credited_peak_rank_points >= 0 AND credited_peak_rank_points <= {int.MaxValue}),
                updated_at_utc     TEXT NOT NULL,
                PRIMARY KEY(season_id, account_key)
            );

            CREATE TABLE IF NOT EXISTS chat_decoration_ownership (
                account_key        TEXT NOT NULL,
                decoration_id      TEXT NOT NULL,
                acquired_at_utc    TEXT NOT NULL,
                PRIMARY KEY(account_key, decoration_id)
            );

            CREATE TABLE IF NOT EXISTS chat_decoration_equipment (
                account_key        TEXT NOT NULL,
                slot               TEXT NOT NULL,
                decoration_id      TEXT NOT NULL,
                equipped_at_utc    TEXT NOT NULL,
                PRIMARY KEY(account_key, slot)
            );

            CREATE TABLE IF NOT EXISTS chat_decoration_operations (
                account_key        TEXT NOT NULL,
                request_id         TEXT NOT NULL,
                action             TEXT NOT NULL,
                decoration_id      TEXT NOT NULL,
                slot               TEXT NULL,
                outcome            TEXT NOT NULL,
                price_berries      INTEGER NOT NULL
                    CHECK(price_berries >= 0 AND price_berries <= {MaxChatDecorationWalletBerries}),
                balance_after_berries INTEGER NOT NULL
                    CHECK(balance_after_berries >= 0 AND balance_after_berries <= {MaxChatDecorationWalletBerries}),
                created_at_utc     TEXT NOT NULL,
                PRIMARY KEY(account_key, request_id)
            );

            CREATE TABLE IF NOT EXISTS rank_exchange_wallet_migration_audit (
                migration_version          INTEGER NOT NULL CHECK(migration_version = 2),
                season_id                  TEXT NOT NULL,
                account_key                TEXT NOT NULL,
                legacy_balance_berries     INTEGER NOT NULL
                    CHECK(legacy_balance_berries >= 0 AND legacy_balance_berries <= {MaxChatDecorationWalletBerries}),
                profile_peak_berries       INTEGER NULL
                    CHECK(profile_peak_berries IS NULL OR
                          (profile_peak_berries >= 0 AND profile_peak_berries <= {MaxChatDecorationWalletBerries})),
                purchase_window_start_utc  TEXT NULL,
                counted_purchase_berries   INTEGER NOT NULL
                    CHECK(counted_purchase_berries >= 0 AND counted_purchase_berries <= {MaxChatDecorationWalletBerries}),
                excluded_purchase_berries  INTEGER NOT NULL
                    CHECK(excluded_purchase_berries >= 0 AND excluded_purchase_berries <= {MaxChatDecorationWalletBerries}),
                reconstructed_balance_berries INTEGER NOT NULL
                    CHECK(reconstructed_balance_berries >= 0 AND reconstructed_balance_berries <= {MaxChatDecorationWalletBerries}),
                migrated_balance_berries   INTEGER NOT NULL
                    CHECK(migrated_balance_berries >= 0 AND migrated_balance_berries <= {MaxChatDecorationWalletBerries}),
                credited_peak_rank_points  INTEGER NOT NULL
                    CHECK(credited_peak_rank_points >= 0 AND credited_peak_rank_points <= {int.MaxValue}),
                migration_rule             TEXT NOT NULL,
                migrated_at_utc            TEXT NOT NULL,
                PRIMARY KEY(migration_version, season_id, account_key)
            );

            CREATE TABLE IF NOT EXISTS rank_exchange_wallet_admin_audit (
                id                         INTEGER PRIMARY KEY AUTOINCREMENT,
                season_id                  TEXT NOT NULL,
                account_key                TEXT NOT NULL,
                display_name               TEXT NOT NULL,
                balance_before_berries     INTEGER NULL
                    CHECK(balance_before_berries IS NULL OR
                          (balance_before_berries >= 0 AND balance_before_berries <= {MaxChatDecorationWalletBerries})),
                balance_after_berries      INTEGER NOT NULL
                    CHECK(balance_after_berries >= 0 AND balance_after_berries <= {MaxChatDecorationWalletBerries}),
                credited_peak_before       INTEGER NULL
                    CHECK(credited_peak_before IS NULL OR
                          (credited_peak_before >= 0 AND credited_peak_before <= {int.MaxValue})),
                credited_peak_after        INTEGER NOT NULL
                    CHECK(credited_peak_after >= 0 AND credited_peak_after <= {int.MaxValue}),
                rank_points_observed       INTEGER NOT NULL
                    CHECK(rank_points_observed >= 0 AND rank_points_observed <= {int.MaxValue}),
                highest_rank_points_observed INTEGER NOT NULL
                    CHECK(highest_rank_points_observed >= rank_points_observed AND
                          highest_rank_points_observed <= {int.MaxValue}),
                reason                     TEXT NOT NULL,
                operator                   TEXT NOT NULL,
                created_at_utc             TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS ix_chat_decoration_equipment_item
                ON chat_decoration_equipment(account_key, decoration_id);
            CREATE INDEX IF NOT EXISTS ix_rank_exchange_wallet_admin_audit_account
                ON rank_exchange_wallet_admin_audit(season_id, account_key, created_at_utc DESC);
            """;
        command.ExecuteNonQuery();
        MigrateChatDecorationCurrencySchema(connection, transaction);
        MigrateLegacyChatDecorationEquipment(connection, transaction);
        transaction.Commit();
    }

    /// <summary>
    /// 将旧版“当前 RP 余额”原子迁移为莓果账本。历史峰值与成功购买流水是唯一权威来源：
    /// 既补回掉分吞掉的额度，也剔除旧版归零后回升造成的重复额度；旧表原样保留用于受控回退。
    /// </summary>
    private static void MigrateChatDecorationCurrencySchema(
        SqliteConnection connection,
        SqliteTransaction transaction)
    {
        var walletColumns = ReadTableColumns(connection, transaction, "rank_exchange_wallets");
        var operationColumns = ReadTableColumns(connection, transaction, "chat_decoration_operations");
        var walletUsesBerries = walletColumns.SetEquals([
            "season_id", "account_key", "balance_berries", "credited_peak_rank_points", "updated_at_utc"
        ]);
        var walletUsesLegacyPoints = walletColumns.SetEquals([
            "season_id", "account_key", "balance_points", "updated_at_utc"
        ]);
        var operationsUseBerries = operationColumns.SetEquals([
            "account_key", "request_id", "action", "decoration_id", "slot", "outcome",
            "price_berries", "balance_after_berries", "created_at_utc"
        ]);
        var operationsUseLegacyPoints = operationColumns.SetEquals([
            "account_key", "request_id", "action", "decoration_id", "slot", "outcome",
            "price_points", "balance_after", "created_at_utc"
        ]);

        if (walletUsesBerries == walletUsesLegacyPoints)
            throw new InvalidOperationException("交易所钱包表结构无法安全识别，拒绝猜测迁移。请先从快照恢复或人工审计。");
        if (operationsUseBerries == operationsUseLegacyPoints)
            throw new InvalidOperationException("聊天装饰操作流水表结构无法安全识别，拒绝猜测迁移。请先从快照恢复或人工审计。");
        if (walletUsesBerries != operationsUseBerries)
            throw new InvalidOperationException("交易所钱包与操作流水的版本不一致，拒绝拼接部分迁移状态。请先从快照恢复或人工审计。");

        var operations = ReadCurrencyOperations(
            connection,
            transaction,
            operationsUseLegacyPoints);
        if (walletUsesLegacyPoints)
            MigrateLegacyChatDecorationWallets(connection, transaction, operations);
        if (operationsUseLegacyPoints)
            MigrateLegacyChatDecorationOperations(connection, transaction, operations);
    }

    private static HashSet<string> ReadTableColumns(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string tableName)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = $"PRAGMA table_info({tableName});";
        using var reader = command.ExecuteReader();
        var columns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (reader.Read()) columns.Add(reader.GetString(1));
        return columns;
    }

    private static List<CurrencyOperationRow> ReadCurrencyOperations(
        SqliteConnection connection,
        SqliteTransaction transaction,
        bool legacyPointColumns)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = legacyPointColumns
            ? """
                SELECT account_key,request_id,action,decoration_id,slot,outcome,
                       price_points,balance_after,created_at_utc
                FROM chat_decoration_operations;
                """
            : """
                SELECT account_key,request_id,action,decoration_id,slot,outcome,
                       price_berries,balance_after_berries,created_at_utc
                FROM chat_decoration_operations;
                """;
        using var reader = command.ExecuteReader();
        var rows = new List<CurrencyOperationRow>();
        while (reader.Read())
        {
            var storedPrice = reader.GetInt64(6);
            var storedBalance = reader.GetInt64(7);
            if (storedPrice < 0 || storedBalance < 0)
                throw new InvalidOperationException("聊天装饰历史流水包含负数，拒绝迁移以免扩大账本损坏。");
            var priceBerries = legacyPointColumns
                ? RankPointsToBerries(storedPrice)
                : storedPrice;
            var balanceBerries = legacyPointColumns
                ? RankPointsToBerries(storedBalance)
                : storedBalance;
            ValidateChatDecorationBerryAmount(priceBerries, "历史流水价格");
            ValidateChatDecorationBerryAmount(balanceBerries, "历史流水余额");
            rows.Add(new CurrencyOperationRow(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.IsDBNull(4) ? null : reader.GetString(4),
                reader.GetString(5),
                priceBerries,
                balanceBerries,
                reader.GetString(8)));
        }
        return rows;
    }

    private static void MigrateLegacyChatDecorationWallets(
        SqliteConnection connection,
        SqliteTransaction transaction,
        IReadOnlyList<CurrencyOperationRow> operations)
    {
        var purchasesBySeason = new Dictionary<
            (string SeasonId, string AccountKey),
            List<(DateTime CreatedAtUtc, long PriceBerries)>>();
        foreach (var operation in operations)
        {
            if (!string.Equals(operation.Action, PurchaseAction, StringComparison.Ordinal)
                || !string.Equals(operation.Outcome, PurchasedOutcome, StringComparison.Ordinal))
                continue;
            if (!DateTime.TryParse(
                    operation.CreatedAtUtc,
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.RoundtripKind,
                    out var createdAtUtc))
                throw new InvalidOperationException("聊天装饰成功购买流水的时间格式无效，拒绝猜测所属赛季。");
            var key = (NaturalSeasonAt(createdAtUtc).Id, operation.AccountKey);
            if (!purchasesBySeason.TryGetValue(key, out var purchases))
            {
                purchases = [];
                purchasesBySeason[key] = purchases;
            }
            purchases.Add((createdAtUtc.ToUniversalTime(), operation.PriceBerries));
        }

        if (ReadTableColumns(connection, transaction, "rank_exchange_wallets_v2").Count != 0)
            throw new InvalidOperationException("发现未知的交易所钱包迁移暂存表，拒绝覆盖可能需要恢复的数据。");

        using (var create = connection.CreateCommand())
        {
            create.Transaction = transaction;
            create.CommandText = $"""
                CREATE TABLE rank_exchange_wallets_v2 (
                    season_id          TEXT NOT NULL,
                    account_key        TEXT NOT NULL,
                    balance_berries    INTEGER NOT NULL
                        CHECK(balance_berries >= 0 AND balance_berries <= {MaxChatDecorationWalletBerries}),
                    credited_peak_rank_points INTEGER NOT NULL
                        CHECK(credited_peak_rank_points >= 0 AND credited_peak_rank_points <= {int.MaxValue}),
                    updated_at_utc     TEXT NOT NULL,
                    PRIMARY KEY(season_id, account_key)
                );
                """;
            create.ExecuteNonQuery();
        }

        var wallets = new List<(string SeasonId, string AccountKey, long BalancePoints, string UpdatedAtUtc)>();
        using (var read = connection.CreateCommand())
        {
            read.Transaction = transaction;
            read.CommandText = "SELECT season_id,account_key,balance_points,updated_at_utc FROM rank_exchange_wallets;";
            using var reader = read.ExecuteReader();
            while (reader.Read())
                wallets.Add((reader.GetString(0), reader.GetString(1), reader.GetInt64(2), reader.GetString(3)));
        }

        var walletKeys = wallets
            .Select(wallet => (wallet.SeasonId, wallet.AccountKey))
            .ToHashSet();
        foreach (var purchaseKey in purchasesBySeason.Keys)
        {
            if (!walletKeys.Contains(purchaseKey))
                throw new InvalidOperationException(
                    $"成功购买流水缺少同赛季钱包（{purchaseKey.SeasonId}/{purchaseKey.AccountKey}），拒绝忽略已消费额度。");
        }

        var migratedAt = ChatDecorationUtcText(DateTime.UtcNow);
        foreach (var wallet in wallets)
        {
            if (wallet.BalancePoints < 0 || wallet.BalancePoints > int.MaxValue)
                throw new InvalidOperationException("旧版交易所钱包余额超出可验证范围，拒绝截断迁移。");
            var legacyBalanceBerries = RankPointsToBerries(wallet.BalancePoints);
            var purchaseWindowStartUtc = ReadChatDecorationPurchaseWindowStartUtc(
                connection,
                transaction,
                wallet.SeasonId,
                wallet.AccountKey);
            long purchasedBerries = 0;
            long excludedPurchaseBerries = 0;
            foreach (var purchase in purchasesBySeason.GetValueOrDefault((wallet.SeasonId, wallet.AccountKey)) ?? [])
            {
                if (purchaseWindowStartUtc is not null && purchase.CreatedAtUtc < purchaseWindowStartUtc.Value)
                    excludedPurchaseBerries = checked(excludedPurchaseBerries + purchase.PriceBerries);
                else
                    purchasedBerries = checked(purchasedBerries + purchase.PriceBerries);
            }
            ValidateChatDecorationBerryAmount(purchasedBerries, "当前排位进度周期历史购买合计");
            ValidateChatDecorationBerryAmount(excludedPurchaseBerries, "排位进度重置前历史购买合计");
            long? profilePeakBerries = null;
            long creditedPeakRankPoints;
            long reconstructedBalanceBerries;
            string migrationRule;

            using (var profile = connection.CreateCommand())
            {
                profile.Transaction = transaction;
                profile.CommandText = """
                    SELECT rank_points,highest_rank_points
                    FROM rank_profiles
                    WHERE season_id=$season AND account_key=$key LIMIT 1;
                    """;
                profile.Parameters.AddWithValue("$season", wallet.SeasonId);
                profile.Parameters.AddWithValue("$key", wallet.AccountKey);
                using var reader = profile.ExecuteReader();
                if (reader.Read())
                {
                    var currentRankPoints = reader.GetInt64(0);
                    var highestRankPoints = reader.GetInt64(1);
                    if (currentRankPoints < 0
                        || highestRankPoints < currentRankPoints
                        || highestRankPoints > int.MaxValue)
                        throw new InvalidOperationException("排位历史峰值无效，拒绝据此迁移交易所钱包。");
                    creditedPeakRankPoints = highestRankPoints;
                    profilePeakBerries = RankPointsToBerries(highestRankPoints);
                    reconstructedBalanceBerries = Math.Max(0, checked(profilePeakBerries.Value - purchasedBerries));
                    migrationRule = purchaseWindowStartUtc is null
                        ? "profile_peak_minus_season_purchases"
                        : "profile_peak_minus_post_faction_selection_purchases";
                }
                else
                {
                    // 钱包创建和排位资料创建原本就在同一事务；孤儿行无法证明峰值，保留或补发都会有重复/丢失风险。
                    throw new InvalidOperationException(
                        $"旧版交易所钱包缺少同赛季排位资料（{wallet.SeasonId}/{wallet.AccountKey}），拒绝猜测迁移。");
                }
            }

            var migratedBalanceBerries = reconstructedBalanceBerries;
            ValidateChatDecorationBerryAmount(migratedBalanceBerries, "迁移后钱包余额");
            using (var insert = connection.CreateCommand())
            {
                insert.Transaction = transaction;
                insert.CommandText = """
                    INSERT INTO rank_exchange_wallets_v2(
                        season_id,account_key,balance_berries,credited_peak_rank_points,updated_at_utc)
                    VALUES($season,$key,$balance,$peak,$updated);
                    """;
                insert.Parameters.AddWithValue("$season", wallet.SeasonId);
                insert.Parameters.AddWithValue("$key", wallet.AccountKey);
                insert.Parameters.AddWithValue("$balance", migratedBalanceBerries);
                insert.Parameters.AddWithValue("$peak", creditedPeakRankPoints);
                insert.Parameters.AddWithValue("$updated", wallet.UpdatedAtUtc);
                insert.ExecuteNonQuery();
            }

            using var audit = connection.CreateCommand();
            audit.Transaction = transaction;
            audit.CommandText = """
                INSERT INTO rank_exchange_wallet_migration_audit(
                    migration_version,season_id,account_key,legacy_balance_berries,profile_peak_berries,
                    purchase_window_start_utc,counted_purchase_berries,excluded_purchase_berries,
                    reconstructed_balance_berries,migrated_balance_berries,
                    credited_peak_rank_points,migration_rule,migrated_at_utc)
                VALUES(2,$season,$key,$legacy,$profilePeak,$windowStart,$purchased,$excluded,
                       $reconstructed,$migrated,$credited,$rule,$at);
                """;
            audit.Parameters.AddWithValue("$season", wallet.SeasonId);
            audit.Parameters.AddWithValue("$key", wallet.AccountKey);
            audit.Parameters.AddWithValue("$legacy", legacyBalanceBerries);
            audit.Parameters.AddWithValue("$profilePeak", (object?)profilePeakBerries ?? DBNull.Value);
            audit.Parameters.AddWithValue(
                "$windowStart",
                purchaseWindowStartUtc is null
                    ? DBNull.Value
                    : ChatDecorationUtcText(purchaseWindowStartUtc.Value));
            audit.Parameters.AddWithValue("$purchased", purchasedBerries);
            audit.Parameters.AddWithValue("$excluded", excludedPurchaseBerries);
            audit.Parameters.AddWithValue("$reconstructed", reconstructedBalanceBerries);
            audit.Parameters.AddWithValue("$migrated", migratedBalanceBerries);
            audit.Parameters.AddWithValue("$credited", creditedPeakRankPoints);
            audit.Parameters.AddWithValue("$rule", migrationRule);
            audit.Parameters.AddWithValue("$at", migratedAt);
            audit.ExecuteNonQuery();
        }

        using var swap = connection.CreateCommand();
        swap.Transaction = transaction;
        swap.CommandText = """
            ALTER TABLE rank_exchange_wallets
                RENAME TO rank_exchange_wallets_legacy_current_rp_v1;
            ALTER TABLE rank_exchange_wallets_v2 RENAME TO rank_exchange_wallets;
            """;
        swap.ExecuteNonQuery();
    }

    /// <summary>
    /// 阵营变更会在同一事务清空当季排位资料和旧钱包，rank_factions.selected_at_utc 是现存的重置边界。
    /// 首次选阵营发生在排位前；若边界不属于目标赛季，则该赛季从头累计。
    /// </summary>
    private static DateTime? ReadChatDecorationPurchaseWindowStartUtc(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string seasonId,
        string accountKey)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT selected_at_utc FROM rank_factions WHERE account_key=$key LIMIT 1;";
        command.Parameters.AddWithValue("$key", accountKey);
        if (command.ExecuteScalar() is not string selectedAtText) return null;
        if (!DateTime.TryParse(
                selectedAtText,
                CultureInfo.InvariantCulture,
                DateTimeStyles.RoundtripKind,
                out var selectedAtUtc))
            throw new InvalidOperationException("排位阵营选择时间格式无效，拒绝猜测交易所迁移边界。");
        selectedAtUtc = selectedAtUtc.ToUniversalTime();
        return string.Equals(NaturalSeasonAt(selectedAtUtc).Id, seasonId, StringComparison.Ordinal)
            ? selectedAtUtc
            : null;
    }

    private static void MigrateLegacyChatDecorationOperations(
        SqliteConnection connection,
        SqliteTransaction transaction,
        IReadOnlyList<CurrencyOperationRow> operations)
    {
        if (ReadTableColumns(connection, transaction, "chat_decoration_operations_v2").Count != 0)
            throw new InvalidOperationException("发现未知的聊天装饰流水迁移暂存表，拒绝覆盖可能需要恢复的数据。");

        using (var create = connection.CreateCommand())
        {
            create.Transaction = transaction;
            create.CommandText = $"""
                CREATE TABLE chat_decoration_operations_v2 (
                    account_key        TEXT NOT NULL,
                    request_id         TEXT NOT NULL,
                    action             TEXT NOT NULL,
                    decoration_id      TEXT NOT NULL,
                    slot               TEXT NULL,
                    outcome            TEXT NOT NULL,
                    price_berries      INTEGER NOT NULL
                        CHECK(price_berries >= 0 AND price_berries <= {MaxChatDecorationWalletBerries}),
                    balance_after_berries INTEGER NOT NULL
                        CHECK(balance_after_berries >= 0 AND balance_after_berries <= {MaxChatDecorationWalletBerries}),
                    created_at_utc     TEXT NOT NULL,
                    PRIMARY KEY(account_key, request_id)
                );
                """;
            create.ExecuteNonQuery();
        }

        foreach (var operation in operations)
        {
            using var insert = connection.CreateCommand();
            insert.Transaction = transaction;
            insert.CommandText = """
                INSERT INTO chat_decoration_operations_v2(
                    account_key,request_id,action,decoration_id,slot,outcome,
                    price_berries,balance_after_berries,created_at_utc)
                VALUES($key,$request,$action,$decoration,$slot,$outcome,$price,$balance,$created);
                """;
            insert.Parameters.AddWithValue("$key", operation.AccountKey);
            insert.Parameters.AddWithValue("$request", operation.RequestId);
            insert.Parameters.AddWithValue("$action", operation.Action);
            insert.Parameters.AddWithValue("$decoration", operation.DecorationId);
            insert.Parameters.AddWithValue("$slot", (object?)operation.Slot ?? DBNull.Value);
            insert.Parameters.AddWithValue("$outcome", operation.Outcome);
            insert.Parameters.AddWithValue("$price", operation.PriceBerries);
            insert.Parameters.AddWithValue("$balance", operation.BalanceAfterBerries);
            insert.Parameters.AddWithValue("$created", operation.CreatedAtUtc);
            insert.ExecuteNonQuery();
        }

        using var swap = connection.CreateCommand();
        swap.Transaction = transaction;
        swap.CommandText = """
            ALTER TABLE chat_decoration_operations
                RENAME TO chat_decoration_operations_legacy_current_rp_v1;
            ALTER TABLE chat_decoration_operations_v2 RENAME TO chat_decoration_operations;
            """;
        swap.ExecuteNonQuery();
    }

    private static long RankPointsToBerries(long rankPoints)
    {
        if (rankPoints < 0 || rankPoints > int.MaxValue)
            throw new InvalidOperationException("排位悬赏点数超出交易所账本的可验证范围。");
        return checked(rankPoints * ChatDecorationCatalog.BerriesPerRankPoint);
    }

    private static void ValidateChatDecorationBerryAmount(long berries, string fieldName)
    {
        if (berries < 0 || berries > MaxChatDecorationWalletBerries)
            throw new InvalidOperationException($"{fieldName}超出安全整数范围，拒绝继续交易所事务。");
    }

    /// <summary>
    /// 将旧六类槽与过渡期的四个编号槽收敛到开场、胜利两个语义槽。
    /// 迁移只删除无法继续使用的装备关系，永久所有权和历史幂等请求永不改动。
    /// </summary>
    private static void MigrateLegacyChatDecorationEquipment(
        SqliteConnection connection,
        SqliteTransaction transaction)
    {
        const string sourceSlotsSql = "'greeting','praise','thanks','surprise','mistake','threat','slot1','slot2','slot3','slot4'";
        var equipment = new List<(string AccountKey, string Slot, string DecorationId, string EquippedAtUtc)>();
        using (var read = connection.CreateCommand())
        {
            read.Transaction = transaction;
            read.CommandText = $"""
                SELECT equipment.account_key,equipment.slot,equipment.decoration_id,equipment.equipped_at_utc
                FROM chat_decoration_equipment AS equipment
                INNER JOIN chat_decoration_ownership AS owned
                    ON owned.account_key=equipment.account_key
                   AND owned.decoration_id=equipment.decoration_id
                WHERE equipment.slot IN ({sourceSlotsSql},'opening','victory')
                ORDER BY equipment.account_key,
                    CASE equipment.slot
                        WHEN 'greeting' THEN 1
                        WHEN 'threat' THEN 2
                        WHEN 'praise' THEN 3
                        WHEN 'thanks' THEN 4
                        WHEN 'surprise' THEN 5
                        WHEN 'mistake' THEN 6
                        WHEN 'slot1' THEN 7
                        WHEN 'slot2' THEN 8
                        WHEN 'slot3' THEN 9
                        WHEN 'slot4' THEN 10
                        WHEN 'opening' THEN 11
                        WHEN 'victory' THEN 12
                        ELSE 99
                    END,
                    equipment.equipped_at_utc,
                    equipment.decoration_id;
                """;
            using var reader = read.ExecuteReader();
            while (reader.Read())
            {
                var decorationId = reader.GetString(2);
                if (ChatDecorationCatalog.Find(decorationId) is null) continue;
                equipment.Add((reader.GetString(0), reader.GetString(1), decorationId, reader.GetString(3)));
            }
        }

        var migratedEquipment = new List<(
            string AccountKey,
            string Slot,
            (string AccountKey, string Slot, string DecorationId, string EquippedAtUtc) Equipment)>();
        foreach (var accountEquipment in equipment.GroupBy(item => item.AccountKey, StringComparer.Ordinal))
        {
            var orderedSources = accountEquipment
                .Where(item => item.Slot is not (ChatDecorationSlots.Opening or ChatDecorationSlots.Victory))
                .ToArray();
            var opening = accountEquipment.FirstOrDefault(item => item.Slot == ChatDecorationSlots.Opening);
            if (string.IsNullOrEmpty(opening.DecorationId))
            {
                opening = orderedSources.FirstOrDefault(item => item.Slot == "greeting");
                if (string.IsNullOrEmpty(opening.DecorationId)) opening = orderedSources.FirstOrDefault();
            }

            var victory = accountEquipment.FirstOrDefault(item => item.Slot == ChatDecorationSlots.Victory);
            // 已使用新装备位的玩家可能主动只装备开场台词；重启不能自动填满另一个装备位。
            if (string.IsNullOrEmpty(victory.DecorationId) && orderedSources.Length > 0)
            {
                victory = orderedSources.FirstOrDefault(item => item.Slot == "threat");
                if (string.IsNullOrEmpty(victory.DecorationId))
                    victory = orderedSources.FirstOrDefault(item => item.DecorationId != opening.DecorationId);
                if (string.IsNullOrEmpty(victory.DecorationId)) victory = opening;
            }

            migratedEquipment.Add((accountEquipment.Key, ChatDecorationSlots.Opening, opening));
            migratedEquipment.Add((accountEquipment.Key, ChatDecorationSlots.Victory, victory));
        }

        using (var cleanup = connection.CreateCommand())
        {
            cleanup.Transaction = transaction;
            cleanup.CommandText = $"""
                DELETE FROM chat_decoration_equipment
                WHERE slot IN ({sourceSlotsSql},'opening','victory');
                """;
            cleanup.ExecuteNonQuery();
        }

        foreach (var item in migratedEquipment)
            UpsertMigratedEquipment(connection, transaction, item.AccountKey, item.Slot, item.Equipment);
    }

    private static void UpsertMigratedEquipment(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string accountKey,
        string slot,
        (string AccountKey, string Slot, string DecorationId, string EquippedAtUtc) equipment)
    {
        if (string.IsNullOrEmpty(equipment.DecorationId)) return;
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO chat_decoration_equipment(account_key,slot,decoration_id,equipped_at_utc)
            VALUES($key,$slot,$decoration,$equipped)
            ON CONFLICT(account_key,slot) DO UPDATE SET
                decoration_id=excluded.decoration_id,
                equipped_at_utc=excluded.equipped_at_utc;
            """;
        command.Parameters.AddWithValue("$key", accountKey);
        command.Parameters.AddWithValue("$slot", slot);
        command.Parameters.AddWithValue("$decoration", equipment.DecorationId);
        command.Parameters.AddWithValue("$equipped", equipment.EquippedAtUtc);
        command.ExecuteNonQuery();
    }

    public ChatDecorationExchangeSnapshot GetChatDecorationExchangeSnapshot(
        string account,
        string? displayName = null,
        DateTime? nowUtc = null)
    {
        lock (_gate)
        {
            RequireChatDecorationExchangeEnabled();
            Initialize();
            var observedAtUtc = (nowUtc ?? DateTime.UtcNow).ToUniversalTime();
            var season = WalletSeasonAt(observedAtUtc);
            using var connection = Open();
            using var transaction = connection.BeginTransaction(deferred: false);
            var normalizedAccount = ValidateChatDecorationAccount(account);
            var profile = LoadOrCreate(connection, transaction, season, normalizedAccount, displayName ?? normalizedAccount);
            var balance = ReadOrCreateChatDecorationWallet(connection, transaction, profile, observedAtUtc);
            var snapshot = BuildChatDecorationExchangeSnapshot(connection, transaction, profile, balance);
            transaction.Commit();
            return snapshot;
        }
    }

    public ChatDecorationMutationResult PurchaseChatDecoration(
        string account,
        string? displayName,
        string decorationId,
        string requestId,
        long expectedPriceBerries,
        DateTime? nowUtc = null)
    {
        lock (_gate)
        {
            RequireChatDecorationExchangeEnabled();
            Initialize();
            if (expectedPriceBerries != ChatDecorationCatalog.PurchasePriceBerries)
                throw new ChatDecorationValidationException("语录价格已更新，请刷新页面后重试；本次未扣除额度。");
            var observedAtUtc = (nowUtc ?? DateTime.UtcNow).ToUniversalTime();
            var normalizedAccount = ValidateChatDecorationAccount(account);
            var normalizedRequestId = ValidateChatDecorationRequestId(requestId);
            var definition = ChatDecorationCatalog.Find(decorationId)
                ?? throw new ChatDecorationValidationException("该聊天装饰不存在或已下架。");
            var season = WalletSeasonAt(observedAtUtc);

            using var connection = Open();
            using var transaction = connection.BeginTransaction(deferred: false);
            var profile = LoadOrCreate(connection, transaction, season, normalizedAccount, displayName ?? normalizedAccount);
            var balance = ReadOrCreateChatDecorationWallet(connection, transaction, profile, observedAtUtc);
            var stored = ReadChatDecorationOperation(connection, transaction, profile.AccountKey, normalizedRequestId);
            if (stored is not null)
            {
                ValidateReplayedChatDecorationOperation(stored, PurchaseAction, definition.Id, null);
                var replaySnapshot = BuildChatDecorationExchangeSnapshot(connection, transaction, profile, balance);
                transaction.Commit();
                return new ChatDecorationMutationResult(
                    PurchaseAction,
                    normalizedRequestId,
                    stored.Outcome,
                    stored.Outcome != InsufficientFundsOutcome,
                    true,
                    replaySnapshot);
            }

            // 历史条目可继续被已拥有者装配和演出，但不能产生新的购买或扣款。
            if (!definition.AvailableForPurchase)
                throw new ChatDecorationValidationException("该聊天语录已下架，历史所有权不受影响。");

            string outcome;
            if (OwnsChatDecoration(connection, transaction, profile.AccountKey, definition.Id))
            {
                outcome = AlreadyOwnedOutcome;
            }
            else if (balance < ChatDecorationCatalog.PurchasePriceBerries)
            {
                outcome = InsufficientFundsOutcome;
            }
            else
            {
                using (var debit = connection.CreateCommand())
                {
                    debit.Transaction = transaction;
                    debit.CommandText = """
                        UPDATE rank_exchange_wallets
                        SET balance_berries=balance_berries-$price, updated_at_utc=$updated
                        WHERE season_id=$season AND account_key=$key AND balance_berries >= $price;
                        """;
                    debit.Parameters.AddWithValue("$price", ChatDecorationCatalog.PurchasePriceBerries);
                    debit.Parameters.AddWithValue("$updated", ChatDecorationUtcText(observedAtUtc));
                    debit.Parameters.AddWithValue("$season", season.Id);
                    debit.Parameters.AddWithValue("$key", profile.AccountKey);
                    if (debit.ExecuteNonQuery() != 1)
                        throw new InvalidOperationException("交易所钱包扣款竞争失败，事务已取消。");
                }

                balance = checked(balance - ChatDecorationCatalog.PurchasePriceBerries);
                using var own = connection.CreateCommand();
                own.Transaction = transaction;
                own.CommandText = """
                    INSERT INTO chat_decoration_ownership(account_key,decoration_id,acquired_at_utc)
                    VALUES($key,$decoration,$created);
                    """;
                own.Parameters.AddWithValue("$key", profile.AccountKey);
                own.Parameters.AddWithValue("$decoration", definition.Id);
                own.Parameters.AddWithValue("$created", ChatDecorationUtcText(observedAtUtc));
                own.ExecuteNonQuery();
                outcome = PurchasedOutcome;
            }

            InsertChatDecorationOperation(
                connection,
                transaction,
                profile.AccountKey,
                normalizedRequestId,
                PurchaseAction,
                definition.Id,
                null,
                outcome,
                outcome == PurchasedOutcome ? ChatDecorationCatalog.PurchasePriceBerries : 0,
                balance,
                observedAtUtc);
            var snapshot = BuildChatDecorationExchangeSnapshot(connection, transaction, profile, balance);
            BeforeChatDecorationMutationCommitForTesting?.Invoke();
            transaction.Commit();
            return new ChatDecorationMutationResult(
                PurchaseAction,
                normalizedRequestId,
                outcome,
                outcome != InsufficientFundsOutcome,
                false,
                snapshot);
        }
    }

    public ChatDecorationMutationResult EquipChatDecoration(
        string account,
        string? displayName,
        string decorationId,
        string slot,
        string requestId,
        DateTime? nowUtc = null)
    {
        lock (_gate)
        {
            RequireChatDecorationExchangeEnabled();
            Initialize();
            var observedAtUtc = (nowUtc ?? DateTime.UtcNow).ToUniversalTime();
            var normalizedAccount = ValidateChatDecorationAccount(account);
            var normalizedRequestId = ValidateChatDecorationRequestId(requestId);
            var normalizedSlot = ChatDecorationSlots.Normalize(slot)
                ?? throw new ChatDecorationValidationException("请选择开场台词或胜利宣言装备位。");
            var definition = ChatDecorationCatalog.Find(decorationId)
                ?? throw new ChatDecorationValidationException("该聊天装饰不存在或已下架。");
            var season = WalletSeasonAt(observedAtUtc);

            using var connection = Open();
            using var transaction = connection.BeginTransaction(deferred: false);
            var profile = LoadOrCreate(connection, transaction, season, normalizedAccount, displayName ?? normalizedAccount);
            var balance = ReadOrCreateChatDecorationWallet(connection, transaction, profile, observedAtUtc);
            var stored = ReadChatDecorationOperation(connection, transaction, profile.AccountKey, normalizedRequestId);
            if (stored is not null)
            {
                ValidateReplayedChatDecorationOperation(stored, EquipAction, definition.Id, normalizedSlot);
                var replaySnapshot = BuildChatDecorationExchangeSnapshot(connection, transaction, profile, balance);
                transaction.Commit();
                return new ChatDecorationMutationResult(
                    EquipAction,
                    normalizedRequestId,
                    stored.Outcome,
                    true,
                    true,
                    replaySnapshot);
            }

            if (!OwnsChatDecoration(connection, transaction, profile.AccountKey, definition.Id))
                throw new ChatDecorationValidationException("请先购买该聊天装饰，再进行装配。");

            var current = ReadEquippedChatDecoration(connection, transaction, profile.AccountKey, normalizedSlot);
            var outcome = string.Equals(current, definition.Id, StringComparison.Ordinal)
                ? AlreadyEquippedOutcome
                : EquippedOutcome;
            if (outcome == EquippedOutcome)
            {
                using var equip = connection.CreateCommand();
                equip.Transaction = transaction;
                equip.CommandText = """
                    INSERT INTO chat_decoration_equipment(account_key,slot,decoration_id,equipped_at_utc)
                    VALUES($key,$slot,$decoration,$equipped)
                    ON CONFLICT(account_key,slot) DO UPDATE SET
                        decoration_id=excluded.decoration_id,
                        equipped_at_utc=excluded.equipped_at_utc;
                    """;
                equip.Parameters.AddWithValue("$key", profile.AccountKey);
                equip.Parameters.AddWithValue("$slot", normalizedSlot);
                equip.Parameters.AddWithValue("$decoration", definition.Id);
                equip.Parameters.AddWithValue("$equipped", ChatDecorationUtcText(observedAtUtc));
                equip.ExecuteNonQuery();
            }

            InsertChatDecorationOperation(
                connection,
                transaction,
                profile.AccountKey,
                normalizedRequestId,
                EquipAction,
                definition.Id,
                normalizedSlot,
                outcome,
                0,
                balance,
                observedAtUtc);
            var snapshot = BuildChatDecorationExchangeSnapshot(connection, transaction, profile, balance);
            BeforeChatDecorationMutationCommitForTesting?.Invoke();
            transaction.Commit();
            return new ChatDecorationMutationResult(
                EquipAction,
                normalizedRequestId,
                outcome,
                true,
                false,
                snapshot);
        }
    }

    public ChatDecorationDefinition? ResolveEquippedChatDecoration(string account, string slot)
    {
        lock (_gate)
        {
            RequireChatDecorationExchangeEnabled();
            Initialize();
            var normalizedSlot = ChatDecorationSlots.Normalize(slot);
            if (normalizedSlot is null || string.IsNullOrWhiteSpace(account)) return null;
            var accountKey = HashAccount(account);
            using var connection = Open();
            using var transaction = connection.BeginTransaction();
            using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = """
                SELECT equipment.decoration_id
                FROM chat_decoration_equipment AS equipment
                INNER JOIN chat_decoration_ownership AS owned
                    ON owned.account_key=equipment.account_key
                   AND owned.decoration_id=equipment.decoration_id
                WHERE equipment.account_key=$key AND equipment.slot=$slot
                LIMIT 1;
                """;
            command.Parameters.AddWithValue("$key", accountKey);
            command.Parameters.AddWithValue("$slot", normalizedSlot);
            var decorationId = command.ExecuteScalar() as string;
            transaction.Commit();
            var definition = ChatDecorationCatalog.Find(decorationId);
            return definition;
        }
    }

    /// <summary>在同一只读事务中锁定某个账号的两个自动触发位置，避免开局读取到跨版本组合。</summary>
    public (ChatDecorationDefinition? Opening, ChatDecorationDefinition? Victory)
        ResolveEquippedChatDecorationLoadout(string account)
    {
        lock (_gate)
        {
            RequireChatDecorationExchangeEnabled();
            Initialize();
            if (string.IsNullOrWhiteSpace(account)) return (null, null);
            var accountKey = HashAccount(account);
            ChatDecorationDefinition? opening = null;
            ChatDecorationDefinition? victory = null;
            using var connection = Open();
            using var transaction = connection.BeginTransaction();
            using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = """
                SELECT equipment.slot,equipment.decoration_id
                FROM chat_decoration_equipment AS equipment
                INNER JOIN chat_decoration_ownership AS owned
                    ON owned.account_key=equipment.account_key
                   AND owned.decoration_id=equipment.decoration_id
                WHERE equipment.account_key=$key AND equipment.slot IN ('opening','victory');
                """;
            command.Parameters.AddWithValue("$key", accountKey);
            using (var reader = command.ExecuteReader())
            {
                while (reader.Read())
                {
                    var definition = ChatDecorationCatalog.Find(reader.GetString(1));
                    if (reader.GetString(0) == ChatDecorationSlots.Opening) opening = definition;
                    else if (reader.GetString(0) == ChatDecorationSlots.Victory) victory = definition;
                }
            }
            transaction.Commit();
            return (opening, victory);
        }
    }

    private void SynchronizeChatDecorationWalletPeak(
        SqliteConnection connection,
        SqliteTransaction transaction,
        Profile profile,
        DateTime observedAtUtc)
    {
        if (!_chatDecorationExchangeEnabled) return;
        ReadOrCreateChatDecorationWallet(connection, transaction, profile, observedAtUtc);
    }

    private void ResetChatDecorationWallet(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string seasonId,
        string accountKey,
        DateTime observedAtUtc)
    {
        if (!_chatDecorationExchangeEnabled) return;
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO rank_exchange_wallets(
                season_id,account_key,balance_berries,credited_peak_rank_points,updated_at_utc)
            VALUES($season,$key,0,0,$updated)
            ON CONFLICT(season_id,account_key) DO UPDATE SET
                balance_berries=0,
                credited_peak_rank_points=0,
                updated_at_utc=excluded.updated_at_utc;
            """;
        command.Parameters.AddWithValue("$season", seasonId);
        command.Parameters.AddWithValue("$key", accountKey);
        command.Parameters.AddWithValue("$updated", ChatDecorationUtcText(observedAtUtc));
        command.ExecuteNonQuery();
    }

    private static long ReadOrCreateChatDecorationWallet(
        SqliteConnection connection,
        SqliteTransaction transaction,
        Profile profile,
        DateTime observedAtUtc)
    {
        if (profile.HighestRankPoints < 0 || profile.HighestRankPoints < profile.RankPoints)
            throw new InvalidOperationException("排位历史峰值无效，拒绝更新交易所账本。");
        var profilePeakBerries = RankPointsToBerries(profile.HighestRankPoints);
        using (var insert = connection.CreateCommand())
        {
            insert.Transaction = transaction;
            insert.CommandText = """
                INSERT INTO rank_exchange_wallets(
                    season_id,account_key,balance_berries,credited_peak_rank_points,updated_at_utc)
                VALUES($season,$key,$balance,$peak,$updated)
                ON CONFLICT(season_id,account_key) DO NOTHING;
                """;
            insert.Parameters.AddWithValue("$season", profile.SeasonId);
            insert.Parameters.AddWithValue("$key", profile.AccountKey);
            insert.Parameters.AddWithValue("$balance", profilePeakBerries);
            insert.Parameters.AddWithValue("$peak", profile.HighestRankPoints);
            insert.Parameters.AddWithValue("$updated", ChatDecorationUtcText(observedAtUtc));
            insert.ExecuteNonQuery();
        }

        long balanceBerries;
        long creditedPeakRankPoints;
        using (var read = connection.CreateCommand())
        {
            read.Transaction = transaction;
            read.CommandText = """
                SELECT balance_berries,credited_peak_rank_points
                FROM rank_exchange_wallets
                WHERE season_id=$season AND account_key=$key;
                """;
            read.Parameters.AddWithValue("$season", profile.SeasonId);
            read.Parameters.AddWithValue("$key", profile.AccountKey);
            using var reader = read.ExecuteReader();
            if (!reader.Read())
                throw new InvalidOperationException("交易所钱包创建后无法读取，事务已取消。");
            balanceBerries = reader.GetInt64(0);
            creditedPeakRankPoints = reader.GetInt64(1);
        }
        ValidateChatDecorationBerryAmount(balanceBerries, "交易所钱包余额");
        if (creditedPeakRankPoints < 0 || creditedPeakRankPoints > int.MaxValue)
            throw new InvalidOperationException("交易所钱包已记账峰值超出安全范围。");

        if (profile.HighestRankPoints <= creditedPeakRankPoints) return balanceBerries;
        var deltaBerries = RankPointsToBerries(profile.HighestRankPoints - creditedPeakRankPoints);
        if (balanceBerries > MaxChatDecorationWalletBerries - deltaBerries)
            throw new InvalidOperationException("交易所钱包补发新峰值时将溢出，排位结算事务已取消。");

        using var update = connection.CreateCommand();
        update.Transaction = transaction;
        update.CommandText = """
            UPDATE rank_exchange_wallets
            SET balance_berries=balance_berries+$delta,
                credited_peak_rank_points=$peak,
                updated_at_utc=$updated
            WHERE season_id=$season AND account_key=$key
              AND credited_peak_rank_points=$credited
              AND balance_berries=$balance;
            """;
        update.Parameters.AddWithValue("$delta", deltaBerries);
        update.Parameters.AddWithValue("$peak", profile.HighestRankPoints);
        update.Parameters.AddWithValue("$updated", ChatDecorationUtcText(observedAtUtc));
        update.Parameters.AddWithValue("$season", profile.SeasonId);
        update.Parameters.AddWithValue("$key", profile.AccountKey);
        update.Parameters.AddWithValue("$credited", creditedPeakRankPoints);
        update.Parameters.AddWithValue("$balance", balanceBerries);
        if (update.ExecuteNonQuery() != 1)
            throw new InvalidOperationException("交易所钱包峰值补发发生竞争，事务已取消。");
        return checked(balanceBerries + deltaBerries);
    }

    private static ChatDecorationExchangeSnapshot BuildChatDecorationExchangeSnapshot(
        SqliteConnection connection,
        SqliteTransaction transaction,
        Profile profile,
        long balanceBerries)
    {
        var owned = new HashSet<string>(StringComparer.Ordinal);
        using (var ownership = connection.CreateCommand())
        {
            ownership.Transaction = transaction;
            ownership.CommandText = "SELECT decoration_id FROM chat_decoration_ownership WHERE account_key=$key;";
            ownership.Parameters.AddWithValue("$key", profile.AccountKey);
            using var reader = ownership.ExecuteReader();
            while (reader.Read()) owned.Add(reader.GetString(0));
        }

        var equippedSlots = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        using (var equipment = connection.CreateCommand())
        {
            equipment.Transaction = transaction;
            equipment.CommandText = """
                SELECT slot,decoration_id
                FROM chat_decoration_equipment
                WHERE account_key=$key AND slot IN ('opening','victory')
                ORDER BY slot;
                """;
            equipment.Parameters.AddWithValue("$key", profile.AccountKey);
            using var reader = equipment.ExecuteReader();
            while (reader.Read())
            {
                var slot = reader.GetString(0);
                var decorationId = reader.GetString(1);
                if (!owned.Contains(decorationId)) continue;
                if (!equippedSlots.TryGetValue(decorationId, out var slots))
                {
                    slots = [];
                    equippedSlots[decorationId] = slots;
                }
                slots.Add(slot);
            }
        }

        var visibleItems = ChatDecorationCatalog.All
            .Where(definition => definition.AvailableForPurchase || owned.Contains(definition.Id))
            .Select(definition => new ChatDecorationExchangeItem(
                definition,
                owned.Contains(definition.Id),
                definition.AvailableForPurchase,
                equippedSlots.TryGetValue(definition.Id, out var slots)
                    ? slots.ToArray()
                    : []))
            .ToArray();
        // 两组都沿用目录原始次序；购买响应产生的新快照会让该条目立即进入前组。
        var items = visibleItems
            .Where(item => item.Owned)
            .Concat(visibleItems.Where(item => !item.Owned))
            .ToArray();
        return new ChatDecorationExchangeSnapshot(
            profile.SeasonId,
            balanceBerries,
            items);
    }

    private static bool OwnsChatDecoration(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string accountKey,
        string decorationId)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            SELECT 1 FROM chat_decoration_ownership
            WHERE account_key=$key AND decoration_id=$decoration LIMIT 1;
            """;
        command.Parameters.AddWithValue("$key", accountKey);
        command.Parameters.AddWithValue("$decoration", decorationId);
        return command.ExecuteScalar() is not null;
    }

    private static string? ReadEquippedChatDecoration(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string accountKey,
        string slot)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            SELECT decoration_id FROM chat_decoration_equipment
            WHERE account_key=$key AND slot=$slot LIMIT 1;
            """;
        command.Parameters.AddWithValue("$key", accountKey);
        command.Parameters.AddWithValue("$slot", slot);
        return command.ExecuteScalar() as string;
    }

    private static StoredChatDecorationOperation? ReadChatDecorationOperation(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string accountKey,
        string requestId)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            SELECT action,decoration_id,slot,outcome
            FROM chat_decoration_operations
            WHERE account_key=$key AND request_id=$request LIMIT 1;
            """;
        command.Parameters.AddWithValue("$key", accountKey);
        command.Parameters.AddWithValue("$request", requestId);
        using var reader = command.ExecuteReader();
        return reader.Read()
            ? new StoredChatDecorationOperation(
                reader.GetString(0),
                reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetString(2),
                reader.GetString(3))
            : null;
    }

    private static void InsertChatDecorationOperation(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string accountKey,
        string requestId,
        string action,
        string decorationId,
        string? slot,
        string outcome,
        long priceBerries,
        long balanceAfterBerries,
        DateTime observedAtUtc)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO chat_decoration_operations(
                account_key,request_id,action,decoration_id,slot,outcome,
                price_berries,balance_after_berries,created_at_utc)
            VALUES($key,$request,$action,$decoration,$slot,$outcome,$price,$balance,$created);
            """;
        command.Parameters.AddWithValue("$key", accountKey);
        command.Parameters.AddWithValue("$request", requestId);
        command.Parameters.AddWithValue("$action", action);
        command.Parameters.AddWithValue("$decoration", decorationId);
        command.Parameters.AddWithValue("$slot", (object?)slot ?? DBNull.Value);
        command.Parameters.AddWithValue("$outcome", outcome);
        command.Parameters.AddWithValue("$price", priceBerries);
        command.Parameters.AddWithValue("$balance", balanceAfterBerries);
        command.Parameters.AddWithValue("$created", ChatDecorationUtcText(observedAtUtc));
        command.ExecuteNonQuery();
    }

    private static void ValidateReplayedChatDecorationOperation(
        StoredChatDecorationOperation operation,
        string action,
        string decorationId,
        string? slot)
    {
        if (string.Equals(operation.Action, action, StringComparison.Ordinal)
            && string.Equals(operation.DecorationId, decorationId, StringComparison.Ordinal)
            && string.Equals(operation.Slot, slot, StringComparison.Ordinal))
            return;
        throw new ChatDecorationValidationException("请求编号已用于其他交易，请刷新交易所后重试。");
    }

    private void RequireChatDecorationExchangeEnabled()
    {
        if (!_chatDecorationExchangeEnabled)
            throw new ChatDecorationValidationException("聊天装饰交易所额度只按标准排位赛季历史峰值累计，超限排位不计入。");
    }

    private static string ValidateChatDecorationAccount(string account)
    {
        var normalized = account?.Trim() ?? string.Empty;
        if (normalized.Length == 0)
            throw new ChatDecorationValidationException("请先登录后再使用聊天装饰交易所。");
        return normalized;
    }

    private static string ValidateChatDecorationRequestId(string requestId)
    {
        var normalized = requestId?.Trim() ?? string.Empty;
        if (normalized.Length is < 8 or > 96 || normalized.Any(char.IsControl))
            throw new ChatDecorationValidationException("交易请求编号无效，请刷新后重试。");
        return normalized;
    }

    private static string ChatDecorationUtcText(DateTime value)
        => value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);

}

public static class RankedModeWire
{
    public const string Standard = "standard";
    public const string Wild = "wild";

    public static RankedMode Parse(string? value)
        => string.Equals(value, Wild, StringComparison.OrdinalIgnoreCase) ? RankedMode.Wild : RankedMode.Standard;

    public static string Value(RankedMode mode) => mode == RankedMode.Wild ? Wild : Standard;
}

public sealed record RankProfileSnapshot(
    string SeasonId,
    DateTime SeasonStartsAtUtc,
    DateTime SeasonEndsAtUtc,
    int PlacementGames,
    int PlacementRequired,
    int RankPoints,
    double MatchRating,
    string? Faction,
    string Tier,
    int? Division,
    int Games,
    int Wins,
    int Losses,
    int HighestRankPoints,
    IReadOnlyList<string> ChampionLeaderNumbers)
{
    public IReadOnlyList<string> SeasonTitles { get; init; } = Array.Empty<string>();
    public string? EquippedSeasonTitle { get; init; }
}

public sealed record RankLeaderboardItem(
    int Rank,
    int FactionRank,
    string DisplayName,
    int RankPoints,
    string Faction,
    string Tier,
    int? Division,
    int Games,
    int Wins,
    double WinRate,
    string? FavoriteLeader,
    IReadOnlyList<string> ChampionLeaderNumbers,
    bool IsCurrentPlayer)
{
    public IReadOnlyList<string> SeasonTitles { get; init; } = Array.Empty<string>();
    public string? EquippedSeasonTitle { get; init; }
}

public sealed record FactionStanding(
    int Rank,
    string Faction,
    long TotalRankPoints,
    int PlayerCount,
    int Games,
    int Wins);

public sealed record RankSnapshot(
    RankProfileSnapshot Profile,
    IReadOnlyList<RankLeaderboardItem> Leaderboard,
    IReadOnlyList<FactionStanding> FactionStandings,
    long SnapshotVersion,
    DateTime GeneratedAtUtc);

internal sealed record RankedMatchmakingProfile(
    double Rating,
    int PlacementGames,
    int RankPoints,
    string? Faction);

public sealed class RankLeaderboardUnavailableException : Exception
{
    public RankLeaderboardUnavailableException(string message) : base(message)
    {
    }
}

public sealed record RankPlayerSettlement(
    string Account,
    int RankPointsBefore,
    int RankPointsAfter,
    int RankPointDelta,
    int BaseRankPointDelta,
    int StreakAdjustment,
    int WinStreakEndedBounty,
    int EndedWinStreak,
    int RankDifference,
    int RankDifferenceAdjustment,
    int RankProtectionAdjustment,
    int ResultStreak,
    bool Won,
    bool RankPointFormulaApplied,
    string Faction,
    string Tier,
    int? Division,
    int PlacementGames,
    int PlacementRequired,
    bool PlacementCompleted,
    int WinStreakBefore,
    int WinStreak)
{
    public bool IsHunterSeason { get; init; }
}

public sealed record RankedMatchSettlement(
    string MatchId,
    RankPlayerSettlement Player0,
    RankPlayerSettlement Player1);

public static class RankWire
{
    public static object Profile(RankProfileSnapshot value) => new
    {
        seasonId = value.SeasonId,
        seasonStartsAtUtc = value.SeasonStartsAtUtc,
        seasonEndsAtUtc = value.SeasonEndsAtUtc,
        placementGames = value.PlacementGames,
        placementRequired = value.PlacementRequired,
        rankPoints = value.RankPoints,
        matchRating = value.MatchRating,
        faction = value.Faction,
        tier = value.Tier,
        division = value.Division,
        games = value.Games,
        wins = value.Wins,
        losses = value.Losses,
        highestRankPoints = value.HighestRankPoints,
        championLeaderNumbers = value.ChampionLeaderNumbers,
        seasonTitles = value.SeasonTitles,
        equippedSeasonTitle = value.EquippedSeasonTitle,
    };

    public static object[] Leaderboard(IReadOnlyList<RankLeaderboardItem> values)
        => values.Select(value => (object)new
        {
            rank = value.Rank,
            factionRank = value.FactionRank,
            displayName = value.DisplayName,
            rankPoints = value.RankPoints,
            faction = value.Faction,
            tier = value.Tier,
            division = value.Division,
            games = value.Games,
            wins = value.Wins,
            winRate = value.WinRate,
            favoriteLeader = value.FavoriteLeader,
            championLeaderNumbers = value.ChampionLeaderNumbers,
            seasonTitles = value.SeasonTitles,
            equippedSeasonTitle = value.EquippedSeasonTitle,
            isCurrentPlayer = value.IsCurrentPlayer,
        }).ToArray();

    public static object[] FactionStandings(IReadOnlyList<FactionStanding> values)
        => values.Select(value => (object)new
        {
            rank = value.Rank,
            faction = value.Faction,
            totalRankPoints = value.TotalRankPoints,
            playerCount = value.PlayerCount,
            games = value.Games,
            wins = value.Wins,
        }).ToArray();

    public static object Settlement(RankPlayerSettlement value) => new
    {
        account = value.Account,
        rankPointsBefore = value.RankPointsBefore,
        rankPointsAfter = value.RankPointsAfter,
        rankPointDelta = value.RankPointDelta,
        baseRankPointDelta = value.BaseRankPointDelta,
        streakAdjustment = value.StreakAdjustment,
        winStreakEndedBounty = value.WinStreakEndedBounty,
        endedWinStreak = value.EndedWinStreak,
        rankDifference = value.RankDifference,
        rankDifferenceAdjustment = value.RankDifferenceAdjustment,
        rankProtectionAdjustment = value.RankProtectionAdjustment,
        resultStreak = value.ResultStreak,
        won = value.Won,
        rankPointFormulaApplied = value.RankPointFormulaApplied,
        faction = value.Faction,
        tier = value.Tier,
        division = value.Division,
        placementGames = value.PlacementGames,
        placementRequired = value.PlacementRequired,
        placementCompleted = value.PlacementCompleted,
        winStreak = value.WinStreak,
        isHunterSeason = value.IsHunterSeason,
    };
}

/// <summary>
/// 排位赛独立 SQLite。测试服和正式服可能共用玩家资料库，因此排位数据必须通过
/// GRANDUMI_RANKED_DB 按环境隔离，不能写入 players.db。
/// </summary>
public sealed partial class RankedStore
{
    public const string PirateFaction = "pirate";
    public const string MarineFaction = "marine";
    public const string GovernmentFaction = "government";
    public const int PlacementRequired = 5;
    public const int NewWorldRankPoints = 1500;
    public const int ThreeHundredMillionBountyRankPoints = 3000;
    public const int SixHundredMillionBountyRankPoints = 6000;
    // 历史名称实际对应中文“10 亿”；保留名称以兼容现有调用方。
    public const int TenBillionBountyRankPoints = 10000;
    public const int TwoBillionBountyRankPoints = 20000;
    public static readonly TimeSpan LeaderboardRefreshInterval = TimeSpan.FromMinutes(10);
    private static readonly int[] PermanentBountyProtectionFloors =
    [
        TwoBillionBountyRankPoints,
        TenBillionBountyRankPoints,
        SixHundredMillionBountyRankPoints,
        ThreeHundredMillionBountyRankPoints,
        NewWorldRankPoints,
    ];
    private const double InitialRating = 1500;
    private const double InitialDeviation = 350;
    private const double InitialVolatility = 0.06;
    private const double GlickoScale = 173.7178;
    private const double Tau = 0.5;
    private static readonly DateTime SeasonAnchorUtc = new(2026, 8, 10, 0, 0, 0, DateTimeKind.Utc);
    private static readonly TimeSpan SeasonLength = TimeSpan.FromDays(56);
    // S3 接续 S2，于北京时间 2027 年 2 月 1 日零点截止。下一季仍需显式发布。
    private static readonly Season BountySeason = new("S3",
        new DateTime(2026, 11, 30, 16, 0, 0, DateTimeKind.Utc),
        new DateTime(2027, 1, 31, 16, 0, 0, DateTimeKind.Utc));
    private const RankedBountySettlementMode ProductionBountySettlementMode =
        RankedBountySettlementMode.BountySeasonThree;
    private static readonly DateTime FrozenBountySeasonReferenceUtc =
        new(2026, 10, 4, 0, 0, 0, DateTimeKind.Utc);
    private static readonly object ProcessInitializationGate = new();
    private readonly object _gate = new();
    private readonly string _databasePath;
    private readonly string _connectionString;
    private readonly LeaderChampionStore _championStore;
    private readonly LeaderStatsStore _leaderStatsStore;
    private readonly bool _chatDecorationExchangeEnabled;
    private readonly RankedBountySettlementMode _bountySettlementMode;
    private readonly bool _testSeasonHonorsEnabled;
    private readonly string _seasonTitleEquipmentDatabasePath;
    private readonly string? _otherSeasonTitleDatabasePath;
    private readonly SemaphoreSlim _leaderboardRefreshGate = new(1, 1);
    private PublicLeaderboardSnapshot? _publicLeaderboardSnapshot;
    private string? _lastLeaderboardRefreshError;
    private bool _initialized;

    internal Action? BeforeLeaderboardSnapshotBuildForTesting { get; set; }
    internal Action? DuringDatabaseInitializationForTesting { get; set; }

    public static RankedStore Default { get; } = new(otherSeasonTitleDatabasePath: ResolveWildDefaultPath());
    public static RankedStore Wild { get; } = new(
        ResolveWildDefaultPath(),
        chatDecorationExchangeEnabled: false,
        seasonTitleEquipmentDatabasePath: ResolveDefaultPath(),
        otherSeasonTitleDatabasePath: ResolveDefaultPath());

    public static RankedStore ForMode(RankedMode mode) => mode == RankedMode.Wild ? Wild : Default;

    public RankedStore(
        string? databasePath = null,
        LeaderChampionStore? championStore = null,
        LeaderStatsStore? leaderStatsStore = null,
        bool chatDecorationExchangeEnabled = true,
        string? seasonTitleEquipmentDatabasePath = null,
        string? otherSeasonTitleDatabasePath = null)
        : this(
            databasePath,
            championStore,
            leaderStatsStore,
            chatDecorationExchangeEnabled,
            ProductionBountySettlementMode,
            Environment.GetEnvironmentVariable("GRANDUMI_TEST_SEASON_HONORS") == "1",
            seasonTitleEquipmentDatabasePath,
            otherSeasonTitleDatabasePath)
    {
    }

    internal RankedStore(
        string? databasePath,
        LeaderChampionStore? championStore,
        LeaderStatsStore? leaderStatsStore,
        bool chatDecorationExchangeEnabled,
        RankedBountySettlementMode bountySettlementMode,
        bool testSeasonHonorsEnabled = false,
        string? seasonTitleEquipmentDatabasePath = null,
        string? otherSeasonTitleDatabasePath = null)
    {
        _databasePath = Path.GetFullPath(databasePath ?? ResolveDefaultPath());
        _championStore = championStore ?? LeaderChampionStore.Default;
        _leaderStatsStore = leaderStatsStore ?? LeaderStatsStore.Default;
        _chatDecorationExchangeEnabled = chatDecorationExchangeEnabled;
        _bountySettlementMode = bountySettlementMode;
        _testSeasonHonorsEnabled = testSeasonHonorsEnabled;
        _seasonTitleEquipmentDatabasePath = Path.GetFullPath(seasonTitleEquipmentDatabasePath ?? _databasePath);
        _otherSeasonTitleDatabasePath = otherSeasonTitleDatabasePath is null ? null : Path.GetFullPath(otherSeasonTitleDatabasePath);
        _connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = _databasePath,
            Mode = SqliteOpenMode.ReadWriteCreate,
            Cache = SqliteCacheMode.Shared,
            Pooling = false,
            DefaultTimeout = 5,
        }.ToString();
    }

    public string DatabasePath => _databasePath;
    public string? LastLeaderboardRefreshError => Volatile.Read(ref _lastLeaderboardRefreshError);
    internal bool IsBountySettlementFrozen =>
        _bountySettlementMode == RankedBountySettlementMode.FrozenAtSeasonOne;

    public static string ResolveDefaultPath()
    {
        var configured = Environment.GetEnvironmentVariable("GRANDUMI_RANKED_DB");
        if (!string.IsNullOrWhiteSpace(configured)) return Path.GetFullPath(configured);
        var dataDir = Environment.GetEnvironmentVariable("GRANDUMI_DATA_DIR");
        if (!string.IsNullOrWhiteSpace(dataDir)) return Path.GetFullPath(Path.Combine(dataDir, "ranked.db"));
        return Path.Combine(Path.GetDirectoryName(Persistence.PlayerDataStore.ResolveDefaultPath())!, "ranked.db");
    }

    public static string ResolveWildDefaultPath()
    {
        var configured = Environment.GetEnvironmentVariable("GRANDUMI_RANKED_WILD_DB");
        if (!string.IsNullOrWhiteSpace(configured)) return Path.GetFullPath(configured);
        var dataDir = Environment.GetEnvironmentVariable("GRANDUMI_DATA_DIR");
        if (!string.IsNullOrWhiteSpace(dataDir)) return Path.GetFullPath(Path.Combine(dataDir, "ranked-wild.db"));
        return Path.Combine(Path.GetDirectoryName(Persistence.PlayerDataStore.ResolveDefaultPath())!, "ranked-wild.db");
    }

    public void Initialize()
    {
        lock (_gate)
        {
            if (_initialized) return;
            // _gate 只保护单个 RankedStore。冷启动、测试或恢复流程可能为同一文件创建多个实例，
            // 甚至同时初始化不同排位库；Microsoft.Data.Sqlite 的 Shared Cache 在并发准备多语句
            // DDL 与 BEGIN IMMEDIATE 时可能产生无效 SQL tail。进程内统一串行化完整建库流程，
            // 跨进程竞争仍由下方 SQLite 立即事务与 busy timeout 负责，迁移原子性不变。
            lock (ProcessInitializationGate)
            {
                if (_initialized) return;
                DuringDatabaseInitializationForTesting?.Invoke();
                Directory.CreateDirectory(Path.GetDirectoryName(_databasePath)!);
                using var connection = Open();
                using var command = connection.CreateCommand();
                command.CommandText = """
                    PRAGMA journal_mode=WAL;
                    PRAGMA synchronous=NORMAL;
                    PRAGMA busy_timeout=5000;

                    CREATE TABLE IF NOT EXISTS rank_profiles (
                        season_id          TEXT NOT NULL,
                        account_key        TEXT NOT NULL,
                        display_name       TEXT NOT NULL,
                        rating             REAL NOT NULL,
                        rating_deviation   REAL NOT NULL,
                        volatility         REAL NOT NULL,
                        rank_points        INTEGER NOT NULL,
                        highest_rank_points INTEGER NOT NULL,
                        placement_games    INTEGER NOT NULL,
                        games              INTEGER NOT NULL,
                        wins               INTEGER NOT NULL,
                        losses             INTEGER NOT NULL,
                        updated_at_utc     TEXT NOT NULL,
                        PRIMARY KEY(season_id, account_key)
                    );

                    CREATE TABLE IF NOT EXISTS rank_factions (
                        account_key        TEXT PRIMARY KEY,
                        faction            TEXT NOT NULL,
                        selected_at_utc    TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS ranked_matches (
                        match_id            TEXT PRIMARY KEY,
                        season_id           TEXT NOT NULL,
                        ended_at_utc         TEXT NOT NULL,
                        player0_key          TEXT NOT NULL,
                        player1_key          TEXT NOT NULL,
                        winner_index         INTEGER NOT NULL,
                        player0_rp_delta     INTEGER NOT NULL,
                        player1_rp_delta     INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS rank_rating_events (
                        id                  INTEGER PRIMARY KEY AUTOINCREMENT,
                        match_id            TEXT NOT NULL,
                        season_id           TEXT NOT NULL,
                        account_key         TEXT NOT NULL,
                        rating_before       REAL NOT NULL,
                        rating_after        REAL NOT NULL,
                        rp_before           INTEGER NOT NULL,
                        rp_after            INTEGER NOT NULL,
                        created_at_utc      TEXT NOT NULL,
                        UNIQUE(match_id, account_key)
                    );

                    CREATE INDEX IF NOT EXISTS ix_rank_profiles_leaderboard
                        ON rank_profiles(season_id, placement_games, rank_points DESC);
                    CREATE INDEX IF NOT EXISTS ix_rank_events_player_day
                        ON rank_rating_events(account_key, season_id, created_at_utc);
                    CREATE INDEX IF NOT EXISTS ix_ranked_matches_season_player0_ended
                        ON ranked_matches(season_id, player0_key, ended_at_utc DESC);
                    CREATE INDEX IF NOT EXISTS ix_ranked_matches_season_player1_ended
                        ON ranked_matches(season_id, player1_key, ended_at_utc DESC);

                    CREATE TABLE IF NOT EXISTS rank_public_snapshot_state (
                        id                  INTEGER PRIMARY KEY CHECK(id = 1),
                        last_version        INTEGER NOT NULL
                    );
                    """;
                command.ExecuteNonQuery();
                if (_chatDecorationExchangeEnabled)
                    InitializeChatDecorationExchangeSchema(connection);
                if (HasSeasonArchives) InitializeSeasonArchives(connection);
                _initialized = true;
            }
        }
    }

    internal bool BothInTopFifthAtStart(IReadOnlyList<string> accounts)
    {
        var now = DateTime.UtcNow;
        var standings = GetCurrentPublicSnapshot(SeasonAt(now), now).Items;
        var cutoff = (standings.Count + 4) / 5;
        var keys = accounts.Select(HashAccount).ToHashSet(StringComparer.Ordinal);
        return keys.Count == 2 && standings.Take(cutoff).Count(row => keys.Contains(row.AccountKey)) == 2;
    }

    public RankSnapshot GetSnapshot(string account, string? displayName = null, DateTime? nowUtc = null)
    {
        var observedAtUtc = (nowUtc ?? DateTime.UtcNow).ToUniversalTime();
        // 冷启动同步补热期间仍可能发生结算；先固定公共版本，再读取个人资料，
        // 确保同一响应里的实时资料不会早于刚生成的公共榜单。
        var publicSnapshot = GetCurrentPublicSnapshot(SeasonAt(observedAtUtc), observedAtUtc);
        var player = ReadRealtimePlayer(account, displayName, observedAtUtc);
        return CombineSnapshot(player, publicSnapshot, account, nowUtc);
    }

    public RankProfileSnapshot GetProfileSnapshot(string account, string? displayName = null, DateTime? nowUtc = null)
    {
        var observedAtUtc = (nowUtc ?? DateTime.UtcNow).ToUniversalTime();
        var player = ReadRealtimePlayer(account, displayName, observedAtUtc);
        return ToSnapshot(player.Profile, player.Season, player.Faction, player.FactionRank, account, nowUtc);
    }

    private RealtimePlayer ReadRealtimePlayer(string account, string? displayName, DateTime observedAtUtc)
    {
        lock (_gate)
        {
            Initialize();
            var season = SeasonAt(observedAtUtc);
            using var connection = Open();
            using var transaction = connection.BeginTransaction();
            var profile = LoadOrCreate(connection, transaction, season, account, displayName ?? account);
            if (!string.Equals(profile.DisplayName, displayName ?? account, StringComparison.Ordinal))
            {
                profile = profile with { DisplayName = displayName ?? account };
                Save(connection, transaction, profile);
            }
            var faction = ReadAffiliation(connection, transaction, season, profile.AccountKey);
            var factionRank = FactionRank(connection, season, profile, faction, transaction);
            transaction.Commit();
            return new RealtimePlayer(profile, season, faction, factionRank);
        }
    }

    /// <summary>阵营仅影响称号和阵营排行榜；更换阵营会重置当前赛季的排位进度。</summary>
    public RankSnapshot? SelectFaction(string account, string? displayName, string faction, DateTime? nowUtc = null,
        bool resetRankProgress = false)
    {
        var observedAtUtc = (nowUtc ?? DateTime.UtcNow).ToUniversalTime();
        var season = SeasonAt(observedAtUtc);
        if (season.IsHunter) return SelectHunterSea(account, displayName, faction, observedAtUtc);
        faction = NormalizeFaction(faction) ?? string.Empty;
        if (faction.Length == 0) return null;

        // 先确保当前赛季有可用公共快照，避免阵营已写入却因榜单失败返回整体失败。
        var publicSnapshot = GetCurrentPublicSnapshot(season, observedAtUtc);
        RealtimePlayer player;

        lock (_gate)
        {
            Initialize();
            using var connection = Open();
            using var transaction = connection.BeginTransaction(deferred: false);
            var profile = LoadOrCreate(connection, transaction, season, account, displayName ?? account);
            var selected = ReadAffiliation(connection, transaction, season, profile.AccountKey);
            if (selected is null)
            {
                using var insert = connection.CreateCommand();
                insert.Transaction = transaction;
                insert.CommandText = season == BountySeason
                    ? "INSERT INTO rank_bounty_season_factions(season_id,account_key,faction) VALUES($season,$key,$faction);"
                    : "INSERT INTO rank_factions(account_key,faction,selected_at_utc) VALUES($key,$faction,$selected);";
                insert.Parameters.AddWithValue("$season", season.Id);
                insert.Parameters.AddWithValue("$key", profile.AccountKey);
                insert.Parameters.AddWithValue("$faction", faction);
                insert.Parameters.AddWithValue("$selected", observedAtUtc.ToString("O", CultureInfo.InvariantCulture));
                insert.ExecuteNonQuery();
                selected = faction;
            }
            else if (!string.Equals(selected, faction, StringComparison.Ordinal))
            {
                // 旧客户端未明确确认时保持原阵营，确保请求不会意外清空进度。
                // 冻结期即使已确认也保持原阵营，避免沿既有重置路径清空赏金、峰值和钱包。
                if (resetRankProgress && !IsBountyFrozenAt(season, observedAtUtc))
                {
                    profile = ResetRankProgress(profile, observedAtUtc);
                    Save(connection, transaction, profile);
                    if (WalletSeasonAt(observedAtUtc) == season)
                        ResetChatDecorationWallet(connection, transaction, season.Id, profile.AccountKey, observedAtUtc);
                    using var update = connection.CreateCommand();
                    update.Transaction = transaction;
                    update.CommandText = season == BountySeason
                        ? "UPDATE rank_bounty_season_factions SET faction=$faction WHERE season_id=$season AND account_key=$key;"
                        : "UPDATE rank_factions SET faction=$faction, selected_at_utc=$selected WHERE account_key=$key;";
                    update.Parameters.AddWithValue("$season", season.Id);
                    update.Parameters.AddWithValue("$key", profile.AccountKey);
                    update.Parameters.AddWithValue("$faction", faction);
                    update.Parameters.AddWithValue("$selected", observedAtUtc.ToString("O", CultureInfo.InvariantCulture));
                    update.ExecuteNonQuery();
                    selected = faction;
                }
            }
            var factionRank = FactionRank(connection, season, profile, selected, transaction);
            transaction.Commit();
            player = new RealtimePlayer(profile, season, selected, factionRank);
        }

        return CombineSnapshot(player, publicSnapshot, account, nowUtc);
    }

    public double GetMatchRating(string account, string? displayName = null, DateTime? nowUtc = null)
        => GetMatchmakingProfile(account, displayName, nowUtc).Rating;

    internal RankedMatchmakingProfile GetMatchmakingProfile(
        string account,
        string? displayName = null,
        DateTime? nowUtc = null)
    {
        lock (_gate)
        {
            Initialize();
            var season = SeasonAt(nowUtc ?? DateTime.UtcNow);
            using var connection = Open();
            using var transaction = connection.BeginTransaction();
            var profile = LoadOrCreate(connection, transaction, season, account, displayName ?? account);
            var faction = ReadAffiliation(connection, transaction, season, profile.AccountKey);
            transaction.Commit();
            return new RankedMatchmakingProfile(
                profile.Rating,
                profile.PlacementGames,
                profile.RankPoints,
                faction);
        }
    }

    public RankedMatchSettlement? RecordMatch(
        string matchId,
        DateTime endedAtUtc,
        string player0Account,
        string player0Name,
        string player1Account,
        string player1Name,
        int winnerIndex,
        DateTime? startedAtUtc = null)
    {
        if (winnerIndex is not (0 or 1)) return null;
        var season = SeasonAt(endedAtUtc);
        if (startedAtUtc is { } startedAt && HasRankedSeasonChanged(startedAt, endedAtUtc)) return null;
        lock (_gate)
        {
            Initialize();
            using var connection = Open();
            using var transaction = connection.BeginTransaction(deferred: false);
            if (MatchExists(connection, transaction, matchId)) return null;

            var before0 = LoadOrCreate(connection, transaction, season, player0Account, player0Name);
            var before1 = LoadOrCreate(connection, transaction, season, player1Account, player1Name);
            if (season.IsHunter)
                return RecordHunterMatch(connection, transaction, season, matchId, endedAtUtc,
                    before0, before1, player0Account, player1Account, winnerIndex);
            var score0 = winnerIndex == 0 ? 1d : 0d;
            var score1 = 1d - score0;
            var afterRating0 = UpdateRating(before0, before1, score0);
            var afterRating1 = UpdateRating(before1, before0, score1);
            var winStreakBefore0 = CurrentWinStreak(connection, transaction, season.Id, before0.AccountKey);
            var winStreakBefore1 = CurrentWinStreak(connection, transaction, season.Id, before1.AccountKey);
            var lossStreakBefore0 = CurrentLossStreak(connection, transaction, season.Id, before0.AccountKey);
            var lossStreakBefore1 = CurrentLossStreak(connection, transaction, season.Id, before1.AccountKey);
            var resultStreak0 = (score0 > 0.5 ? winStreakBefore0 : lossStreakBefore0) + 1;
            var resultStreak1 = (score1 > 0.5 ? winStreakBefore1 : lossStreakBefore1) + 1;
            var winStreakEndedBounty0 = winnerIndex == 0
                ? CalculateWinStreakEndedBounty(before1.RankPoints, winStreakBefore1)
                : 0;
            var winStreakEndedBounty1 = winnerIndex == 1
                ? CalculateWinStreakEndedBounty(before0.RankPoints, winStreakBefore0)
                : 0;
            var calculation0 = CalculateRankPoints(before0, before1, score0 > 0.5, resultStreak0, winStreakEndedBounty0);
            var calculation1 = CalculateRankPoints(before1, before0, score1 > 0.5, resultStreak1, winStreakEndedBounty1);
            var freezeBounty = IsBountyFrozenAt(season, endedAtUtc);
            if (freezeBounty)
            {
                // 对局事实仍需落库以延续胜负、连胜与幂等边界；只冻结所有赏金公式分项。
                calculation0 = FreezeRankPointCalculation(calculation0);
                calculation1 = FreezeRankPointCalculation(calculation1);
            }
            var after0 = ApplyResult(before0, afterRating0, score0, calculation0, freezeBounty);
            var after1 = ApplyResult(before1, afterRating1, score1, calculation1, freezeBounty);

            Save(connection, transaction, after0);
            Save(connection, transaction, after1);
            if (!freezeBounty && WalletSeasonAt(endedAtUtc) == season)
            {
                SynchronizeChatDecorationWalletPeak(
                    connection,
                    transaction,
                    after0,
                    endedAtUtc);
                SynchronizeChatDecorationWalletPeak(
                    connection,
                    transaction,
                    after1,
                    endedAtUtc);
            }
            InsertMatch(connection, transaction, matchId, season.Id, endedAtUtc, before0.AccountKey,
                before1.AccountKey, winnerIndex, after0.RankPoints - before0.RankPoints,
                after1.RankPoints - before1.RankPoints);
            InsertEvent(connection, transaction, matchId, season.Id, before0, after0, endedAtUtc);
            InsertEvent(connection, transaction, matchId, season.Id, before1, after1, endedAtUtc);
            var faction0 = ReadAffiliation(connection, transaction, season, after0.AccountKey);
            var faction1 = ReadAffiliation(connection, transaction, season, after1.AccountKey);
            var winStreak0 = winnerIndex == 0 ? winStreakBefore0 + 1 : 0;
            var winStreak1 = winnerIndex == 1 ? winStreakBefore1 + 1 : 0;
            transaction.Commit();
            return new RankedMatchSettlement(
                matchId,
                ToSettlement(player0Account, before0, after0, calculation0, faction0, FactionRank(connection, season, after0, faction0), winStreakBefore0, winStreak0, winStreakBefore1),
                ToSettlement(player1Account, before1, after1, calculation1, faction1, FactionRank(connection, season, after1, faction1), winStreakBefore1, winStreak1, winStreakBefore0));
        }
    }

    private static int CalculateWinStreakEndedBounty(int defeatedRankPoints, int endedWinStreak)
    {
        if (endedWinStreak < GlobalAnnouncementPolicy.RankedWinStreakAnnouncementThreshold) return 0;
        if (defeatedRankPoints < NewWorldRankPoints) return 0;

        return SettlementRulesFor(defeatedRankPoints).WinStreakCap;
    }

    private static SettlementRules SettlementRulesFor(int rankPoints)
        => rankPoints switch
        {
            >= TwoBillionBountyRankPoints => new SettlementRules(500, 250, 126, 126),
            >= TenBillionBountyRankPoints => new SettlementRules(250, 125, 63, 63),
            >= SixHundredMillionBountyRankPoints => new SettlementRules(150, 75, 38, 38),
            >= ThreeHundredMillionBountyRankPoints => new SettlementRules(80, 40, 20, 20),
            >= NewWorldRankPoints => new SettlementRules(40, 20, 10, 10),
            _ => new SettlementRules(20, 10, 5, 5),
        };

    private static RankPointCalculation CalculateRankPoints(
        Profile self,
        Profile opponent,
        bool won,
        int resultStreak,
        int winStreakEndedBounty)
    {
        if (self.PlacementGames < PlacementRequired)
            return new RankPointCalculation(0, 0, 0, self.RankPoints - opponent.RankPoints, 0, 0, resultStreak, won, false);

        var settlementRules = SettlementRulesFor(self.RankPoints);
        var baseDelta = won ? settlementRules.BaseDelta : -settlementRules.BaseDelta;
        var streakAdjustment = Math.Clamp(resultStreak - 1, 0,
            won ? settlementRules.WinStreakCap : settlementRules.LossStreakCap);
        // 未完成定级的对手没有可比较的可见 RP，不参与分差修正。
        var rankDifference = opponent.PlacementGames >= PlacementRequired
            ? self.RankPoints - opponent.RankPoints
            : 0;
        var rankDifferenceAdjustmentCap = settlementRules.RankDifferenceCap;
        var rankDifferenceAdjustment = rankDifference switch
        {
            < 0 => Math.Clamp((-rankDifference) / 100, 0, rankDifferenceAdjustmentCap),
            // 分差只用于奖励低悬赏玩家以下克上、减轻失败损失。
            // 高悬赏玩家维持本档位的基础胜负变化，不再因匹配到低悬赏对手而少赢或多扣。
            > 0 => 0,
            _ => 0,
        };
        return new RankPointCalculation(baseDelta, streakAdjustment, winStreakEndedBounty, rankDifference,
            rankDifferenceAdjustment, baseDelta + streakAdjustment + winStreakEndedBounty + rankDifferenceAdjustment,
            resultStreak, won, true);
    }

    private static RankPointCalculation FreezeRankPointCalculation(RankPointCalculation calculation)
        => new(
            0,
            0,
            0,
            calculation.RankDifference,
            0,
            0,
            calculation.ResultStreak,
            calculation.Won,
            false);

    private static Profile ApplyResult(
        Profile before,
        RatingUpdate afterRating,
        double score,
        RankPointCalculation calculation,
        bool freezeBountySettlement)
    {
        var placementGames = Math.Min(PlacementRequired, before.PlacementGames + 1);
        var games = before.Games + 1;
        var wins = before.Wins + (score > 0.5 ? 1 : 0);
        var losses = before.Losses + (score < 0.5 ? 1 : 0);
        var rankPoints = before.RankPoints;

        if (!freezeBountySettlement && placementGames == PlacementRequired && before.PlacementGames < PlacementRequired)
        {
            // 定级最高黄金 I；隐藏分继续保留真实水平并用于后续追赶。
            rankPoints = Math.Clamp((int)Math.Round((afterRating.Rating - 1200) * 2), 0, 899);
        }
        else if (!freezeBountySettlement && before.PlacementGames >= PlacementRequired)
        {
            // 可见 RP 按赛前悬赏档位取基础分，再叠加连续胜负和赛前可见 RP 分差修正。
            // Glicko 隐藏分仍独立更新且只用于匹配。
            var delta = calculation.IntendedDelta;
            if (score < 0.5 && before.RankPoints < 300) delta = 0; // 青铜不扣可见分
            rankPoints = Math.Max(0, before.RankPoints + delta);
            rankPoints = Math.Max(RankProtectionFloor(before.HighestRankPoints), rankPoints);
        }

        return before with
        {
            Rating = afterRating.Rating,
            RatingDeviation = afterRating.Deviation,
            Volatility = afterRating.Volatility,
            RankPoints = rankPoints,
            HighestRankPoints = freezeBountySettlement
                ? before.HighestRankPoints
                : Math.Max(before.HighestRankPoints, rankPoints),
            PlacementGames = placementGames,
            Games = games,
            Wins = wins,
            Losses = losses,
            UpdatedAtUtc = DateTime.UtcNow,
        };
    }

    private static int RankProtectionFloor(int highestRankPoints)
    {
        // 每个基础结算分变化的悬赏档位都是永久地板；达到后不再掉回上一档。
        foreach (var floor in PermanentBountyProtectionFloors)
            if (highestRankPoints >= floor) return floor;

        // 保留原有白银、黄金大段保护；白金至新世界前仍按既有规则完整升降。
        if (highestRankPoints >= 600 && highestRankPoints < 900) return 600;
        if (highestRankPoints >= 300 && highestRankPoints < 600) return 300;
        return 0;
    }

    private static Profile ResetRankProgress(Profile profile, DateTime resetAtUtc)
        => profile with
        {
            Rating = InitialRating,
            RatingDeviation = InitialDeviation,
            Volatility = InitialVolatility,
            RankPoints = 0,
            HighestRankPoints = 0,
            PlacementGames = 0,
            Games = 0,
            Wins = 0,
            Losses = 0,
            UpdatedAtUtc = resetAtUtc.ToUniversalTime(),
        };

    private static RatingUpdate UpdateRating(Profile self, Profile opponent, double score)
    {
        var mu = (self.Rating - 1500) / GlickoScale;
        var phi = self.RatingDeviation / GlickoScale;
        var muJ = (opponent.Rating - 1500) / GlickoScale;
        var phiJ = opponent.RatingDeviation / GlickoScale;
        var g = 1 / Math.Sqrt(1 + 3 * phiJ * phiJ / (Math.PI * Math.PI));
        var e = 1 / (1 + Math.Exp(-g * (mu - muJ)));
        var v = 1 / (g * g * e * (1 - e));
        var delta = v * g * (score - e);
        var sigmaPrime = SolveVolatility(phi, self.Volatility, delta, v);
        var phiStar = Math.Sqrt(phi * phi + sigmaPrime * sigmaPrime);
        var phiPrime = 1 / Math.Sqrt(1 / (phiStar * phiStar) + 1 / v);
        var muPrime = mu + phiPrime * phiPrime * g * (score - e);
        return new RatingUpdate(
            1500 + GlickoScale * muPrime,
            Math.Clamp(GlickoScale * phiPrime, 30, 350),
            sigmaPrime);
    }

    private static double SolveVolatility(double phi, double sigma, double delta, double v)
    {
        const double epsilon = 0.000001;
        var a = Math.Log(sigma * sigma);
        double F(double x)
        {
            var ex = Math.Exp(x);
            var top = ex * (delta * delta - phi * phi - v - ex);
            var bottom = 2 * Math.Pow(phi * phi + v + ex, 2);
            return top / bottom - (x - a) / (Tau * Tau);
        }

        var A = a;
        double B;
        if (delta * delta > phi * phi + v)
            B = Math.Log(delta * delta - phi * phi - v);
        else
        {
            var k = 1;
            while (F(a - k * Tau) < 0) k++;
            B = a - k * Tau;
        }

        var fA = F(A);
        var fB = F(B);
        while (Math.Abs(B - A) > epsilon)
        {
            var C = A + (A - B) * fA / (fB - fA);
            var fC = F(C);
            if (fC * fB <= 0) { A = B; fA = fB; }
            else fA /= 2;
            B = C;
            fB = fC;
        }
        return Math.Exp(A / 2);
    }

    private static RankPlayerSettlement ToSettlement(
        string account,
        Profile before,
        Profile after,
        RankPointCalculation calculation,
        string? faction,
        int? factionRank,
        int winStreakBefore,
        int winStreak,
        int opponentWinStreakBefore)
    {
        var (tier, division) = RankLabel(after.RankPoints, faction, factionRank);
        var actualDelta = after.RankPoints - before.RankPoints;
        var rankProtectionAdjustment = calculation.FormulaApplied
            ? actualDelta - calculation.IntendedDelta
            : 0;
        return new RankPlayerSettlement(account, before.RankPoints, after.RankPoints,
            actualDelta, calculation.BaseDelta, calculation.StreakAdjustment, calculation.WinStreakEndedBounty,
            calculation.WinStreakEndedBounty > 0 ? opponentWinStreakBefore : 0, calculation.RankDifference,
            calculation.RankDifferenceAdjustment, rankProtectionAdjustment, calculation.ResultStreak,
            calculation.Won, calculation.FormulaApplied, faction ?? string.Empty, tier, division, after.PlacementGames,
            PlacementRequired, before.PlacementGames < PlacementRequired && after.PlacementGames == PlacementRequired,
            winStreakBefore, winStreak);
    }

    private RankProfileSnapshot ToSnapshot(Profile profile, Season season, string? faction, int? factionRank,
        string account, DateTime? nowUtc)
    {
        var (tier, division) = season.IsHunter && faction is null
            ? ("待选择海域", (int?)null) : RankLabel(profile.RankPoints, faction, factionRank);
        IReadOnlyList<string> championLeaderNumbers;
        try
        {
            championLeaderNumbers = _championStore.GetChampionLeaderNumbers(account, nowUtc);
        }
        catch
        {
            // 称号数据源暂不可用时只隐藏称号，不影响排位资料加载。
            championLeaderNumbers = Array.Empty<string>();
        }
        var seasonTitles = ReadSeasonTitles(profile.AccountKey);
        return new RankProfileSnapshot(season.Id, season.StartsAtUtc, season.EndsAtUtc,
            profile.PlacementGames, season.IsHunter ? 0 : PlacementRequired, profile.RankPoints, profile.Rating, faction, tier, division,
            profile.Games, profile.Wins, profile.Losses, profile.HighestRankPoints, championLeaderNumbers)
        { SeasonTitles = seasonTitles, EquippedSeasonTitle = ReadEquippedSeasonTitle(profile.AccountKey, seasonTitles) };
    }

    public static (string Tier, int? Division) RankLabel(int rankPoints, string? faction = null, int? factionRank = null)
    {
        if (IsSea(faction)) return (HunterTier(rankPoints), null);
        if (rankPoints >= NewWorldRankPoints) return (NewWorldTitle(faction, factionRank), null);
        var tiers = faction switch
        {
            PirateFaction => new[] { "见习海贼", "海贼战斗员", "海贼干部", "副船长", "船长" },
            MarineFaction => new[] { "海军三等兵", "海军少尉", "海军少校", "海军少将", "海军中将" },
            GovernmentFaction => new[] { "政府线人", "初级特工", "CP9 特工", "CP0 特工", "浅海契约" },
            _ => new[] { "未选择阵营", "未选择阵营", "未选择阵营", "未选择阵营", "未选择阵营" },
        };
        var tierIndex = Math.Clamp(rankPoints / 300, 0, tiers.Length - 1);
        var within = Math.Clamp(rankPoints - tierIndex * 300, 0, 299);
        return (tiers[tierIndex], 3 - within / 100);
    }

    private static string NewWorldTitle(string? faction, int? factionRank) => (faction, factionRank) switch
    {
        (PirateFaction, 1) => "海贼王",
        (PirateFaction, >= 2 and <= 5) => "四皇",
        (MarineFaction, 1) => "海军元帅",
        (MarineFaction, >= 2 and <= 4) => "海军大将",
        (GovernmentFaction, 1) => "世界之王",
        (GovernmentFaction, >= 2 and <= 6) => "五老星",
        (PirateFaction, _) => "超新星",
        (MarineFaction, _) => "大将候补",
        (GovernmentFaction, _) => "神之骑士团",
        _ => "新世界",
    };

    private static string? NormalizeFaction(string? faction) => faction?.Trim().ToLowerInvariant() switch
    {
        PirateFaction => PirateFaction,
        MarineFaction => MarineFaction,
        GovernmentFaction => GovernmentFaction,
        _ => null,
    };

    private Season SeasonAt(DateTime utc) => _bountySettlementMode switch
    {
        RankedBountySettlementMode.BountySeasonThree => utc.ToUniversalTime() < BountySeason.StartsAtUtc ? HunterSeason : BountySeason,
        RankedBountySettlementMode.HuntersSeasonTwo => HunterSeason,
        RankedBountySettlementMode.FrozenAtSeasonOne => NaturalSeasonAt(FrozenBountySeasonReferenceUtc),
        _ => NaturalSeasonAt(utc),
    };

    internal bool IsHunterSeasonAt(DateTime utc) => SeasonAt(utc).IsHunter;

    internal bool HasRankedSeasonChanged(DateTime startedAtUtc, DateTime endedAtUtc)
        => SeasonAt(startedAtUtc) != SeasonAt(endedAtUtc);

    internal bool IsBountyFrozenAt(DateTime utc) => IsBountyFrozenAt(SeasonAt(utc), utc);

    private bool IsBountyFrozenAt(Season season, DateTime utc)
        => IsBountySettlementFrozen || (season == BountySeason && utc.ToUniversalTime() >= season.EndsAtUtc);

    private static Season NaturalSeasonAt(DateTime utc)
    {
        utc = utc.ToUniversalTime();
        var index = Math.Max(1, (int)Math.Floor((utc - SeasonAnchorUtc).TotalDays / SeasonLength.TotalDays) + 1);
        var start = SeasonAnchorUtc.AddTicks(SeasonLength.Ticks * (index - 1L));
        return new Season($"S{index}", start, start.Add(SeasonLength));
    }

    public bool TryRefreshLeaderboardSnapshot(DateTime? nowUtc = null)
    {
        Initialize();
        if (!_leaderboardRefreshGate.Wait(0)) return false;

        try
        {
            Volatile.Write(ref _lastLeaderboardRefreshError, null);
            var observedAtUtc = (nowUtc ?? DateTime.UtcNow).ToUniversalTime();
            BeforeLeaderboardSnapshotBuildForTesting?.Invoke();
            var candidate = BuildPublicLeaderboardSnapshot(observedAtUtc);
            ValidatePublicLeaderboardSnapshot(candidate);

            // 真实时钟跨越赛季边界时丢弃旧赛季候选，不让它成为新的可见版本。
            if (nowUtc is null && !string.Equals(
                    candidate.SeasonId,
                    SeasonAt(DateTime.UtcNow).Id,
                    StringComparison.Ordinal))
                throw new InvalidOperationException("赛季已切换，丢弃旧赛季排位榜候选快照");

            var version = ReserveNextSnapshotVersion();
            var published = new PublicLeaderboardSnapshot(
                candidate.SeasonId,
                version,
                candidate.GeneratedAtUtc,
                Array.AsReadOnly(candidate.Items.ToArray()),
                Array.AsReadOnly(candidate.FactionStandings.ToArray()))
            { SeasonTitleEquipmentRevision = candidate.SeasonTitleEquipmentRevision };
            Volatile.Write(ref _publicLeaderboardSnapshot, published);
            Volatile.Write(ref _lastLeaderboardRefreshError, null);
            return true;
        }
        catch (Exception ex)
        {
            Volatile.Write(ref _lastLeaderboardRefreshError, ex.Message);
            return false;
        }
        finally
        {
            _leaderboardRefreshGate.Release();
        }
    }

    public async Task RunLeaderboardRefreshLoopAsync(
        TimeSpan interval,
        TimeSpan initialDelay,
        CancellationToken cancellationToken,
        Action<string>? logError = null)
    {
        if (interval <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(interval));
        if (initialDelay < TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(initialDelay));

        try
        {
            if (initialDelay > TimeSpan.Zero) await Task.Delay(initialDelay, cancellationToken);
            while (!cancellationToken.IsCancellationRequested)
            {
                if (!TryRefreshLeaderboardSnapshot() && LastLeaderboardRefreshError is { Length: > 0 } error)
                    logError?.Invoke(error);
                await Task.Delay(interval, cancellationToken);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // 正常关服：取消后不再启动新一轮快照。
        }
    }

    private PublicLeaderboardSnapshot GetCurrentPublicSnapshot(Season season, DateTime observedAtUtc)
    {
        var current = Volatile.Read(ref _publicLeaderboardSnapshot);
        if (current is not null && string.Equals(current.SeasonId, season.Id, StringComparison.Ordinal))
        {
            RefreshSeasonTitleDisplay();
            return Volatile.Read(ref _publicLeaderboardSnapshot) ?? current;
        }

        // 启动预热失败或赛季刚切换时，首个请求允许单次同步补热。
        TryRefreshLeaderboardSnapshot(observedAtUtc);
        current = Volatile.Read(ref _publicLeaderboardSnapshot);
        if (current is not null && string.Equals(current.SeasonId, season.Id, StringComparison.Ordinal))
            return current;

        throw new RankLeaderboardUnavailableException(
            LastLeaderboardRefreshError is { Length: > 0 } error
                ? $"排位榜快照暂时不可用：{error}"
                : "排位榜正在生成，请稍后重试");
    }

    private RankSnapshot CombineSnapshot(
        RealtimePlayer player,
        PublicLeaderboardSnapshot publicSnapshot,
        string account,
        DateTime? nowUtc)
    {
        var leaderboard = publicSnapshot.Items
            .Where(entry => entry.Item.Rank <= 100
                || entry.Item.FactionRank <= 100
                || string.Equals(entry.AccountKey, player.Profile.AccountKey, StringComparison.Ordinal))
            .Select(entry => entry.Item with
            {
                IsCurrentPlayer = string.Equals(entry.AccountKey, player.Profile.AccountKey, StringComparison.Ordinal),
            })
            .ToArray();
        return new RankSnapshot(
            ToSnapshot(player.Profile, player.Season, player.Faction, player.FactionRank, account, nowUtc),
            leaderboard,
            publicSnapshot.FactionStandings,
            publicSnapshot.Version,
            publicSnapshot.GeneratedAtUtc);
    }

    private PublicLeaderboardCandidate BuildPublicLeaderboardSnapshot(DateTime observedAtUtc)
    {
        var season = SeasonAt(observedAtUtc);
        List<RankedLeaderboardEntry> entries;
        IReadOnlyList<FactionStanding> factionStandings;
        IReadOnlyDictionary<string, IReadOnlyList<string>> seasonTitles;
        var equipment = ReadSeasonTitleEquipment();
        using (var connection = Open())
        using (var transaction = connection.BeginTransaction(deferred: true))
        {
            entries = ReadRankedLeaderboardEntries(connection, transaction, season);
            factionStandings = ReadFactionStandings(connection, transaction, season);
            seasonTitles = ReadAllSeasonTitles(connection, transaction);
            transaction.Commit();
        }

        // 外部统计是快照的必要组成部分；任一数据源失败都放弃候选，继续服务上一版。
        var accountKeys = entries.Select(entry => entry.AccountKey).ToArray();
        var favoriteLeaders = _leaderStatsStore.GetFavoriteLeaders(accountKeys);
        var championLeaderNumbersByPlayer = _championStore.GetChampionLeaderNumbersByPlayerKeys(
            accountKeys,
            observedAtUtc);

        var items = entries.Select(entry =>
        {
            var label = RankLabel(entry.RankPoints, entry.Faction, entry.FactionRank);
            favoriteLeaders.TryGetValue(entry.AccountKey, out var favoriteLeader);
            championLeaderNumbersByPlayer.TryGetValue(entry.AccountKey, out var championLeaderNumbers);
            return new CachedRankLeaderboardItem(
                entry.AccountKey,
                new RankLeaderboardItem(
                    entry.GlobalRank,
                    entry.FactionRank,
                    entry.DisplayName,
                    entry.RankPoints,
                    entry.Faction,
                    label.Tier,
                    label.Division,
                    entry.Games,
                    entry.Wins,
                    entry.Games == 0 ? 0 : Math.Round(entry.Wins * 100d / entry.Games, 1),
                    favoriteLeader?.LeaderNumber,
                    championLeaderNumbers ?? Array.Empty<string>(),
                    false) {
                        SeasonTitles = seasonTitles.GetValueOrDefault(entry.AccountKey) ?? Array.Empty<string>(),
                        EquippedSeasonTitle = ValidEquippedTitle(entry.AccountKey, seasonTitles, equipment.Titles),
                    });
        }).ToArray();

        return new PublicLeaderboardCandidate(
            season.Id,
            observedAtUtc,
            items,
            factionStandings) { SeasonTitleEquipmentRevision = equipment.Revision };
    }

    private List<RankedLeaderboardEntry> ReadRankedLeaderboardEntries(
        SqliteConnection connection,
        SqliteTransaction transaction,
        Season season)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = $"""
            WITH eligible AS (
                SELECT p.account_key, p.display_name, p.rank_points, p.games, p.wins, f.faction,
                       p.rating, p.rating_deviation, p.updated_at_utc
                FROM rank_profiles p
                JOIN {AffiliationTable(season)} f ON f.account_key=p.account_key
                WHERE p.season_id=$season AND p.placement_games >= $placements
            ), ranked AS (
                SELECT *,
                       ROW_NUMBER() OVER (ORDER BY rank_points DESC, (rating - 2 * rating_deviation) DESC, updated_at_utc ASC, account_key ASC) AS global_rank,
                       ROW_NUMBER() OVER (PARTITION BY faction ORDER BY rank_points DESC, (rating - 2 * rating_deviation) DESC, updated_at_utc ASC, account_key ASC) AS faction_rank
                FROM eligible
            )
            SELECT account_key, display_name, rank_points, games, wins, faction, global_rank, faction_rank
            FROM ranked
            ORDER BY global_rank ASC;
            """;
        command.Parameters.AddWithValue("$season", season.Id);
        command.Parameters.AddWithValue("$placements", season.IsHunter ? 0 : PlacementRequired);
        using var reader = command.ExecuteReader();
        var result = new List<RankedLeaderboardEntry>();
        while (reader.Read())
        {
            result.Add(new RankedLeaderboardEntry(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetInt32(2),
                reader.GetInt32(3),
                reader.GetInt32(4),
                reader.GetString(5),
                reader.GetInt32(6),
                reader.GetInt32(7)));
        }
        return result;
    }

    private IReadOnlyList<FactionStanding> ReadFactionStandings(
        SqliteConnection connection,
        SqliteTransaction transaction,
        Season season)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = $"""
            WITH totals AS (
                SELECT f.faction,
                       SUM(p.rank_points) AS total_points,
                       COUNT(*) AS player_count,
                       SUM(p.games) AS games,
                       SUM(p.wins) AS wins
                FROM rank_profiles p
                JOIN {AffiliationTable(season)} f ON f.account_key=p.account_key
                WHERE p.season_id=$season AND p.placement_games >= $placements
                GROUP BY f.faction
            )
            SELECT faction, total_points, player_count, games, wins,
                   ROW_NUMBER() OVER (ORDER BY total_points DESC, wins DESC, faction ASC) AS faction_rank
            FROM totals
            ORDER BY faction_rank;
            """;
        command.Parameters.AddWithValue("$season", season.Id);
        command.Parameters.AddWithValue("$placements", season.IsHunter ? 0 : PlacementRequired);
        using var reader = command.ExecuteReader();
        var result = new List<FactionStanding>();
        while (reader.Read())
        {
            result.Add(new FactionStanding(
                reader.GetInt32(5), reader.GetString(0), reader.GetInt64(1),
                reader.GetInt32(2), reader.GetInt32(3), reader.GetInt32(4)));
        }
        return result;
    }

    private long ReserveNextSnapshotVersion()
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO rank_public_snapshot_state(id,last_version) VALUES(1,1)
            ON CONFLICT(id) DO UPDATE SET last_version=last_version+1
            RETURNING last_version;
            """;
        var version = Convert.ToInt64(command.ExecuteScalar(), CultureInfo.InvariantCulture);
        transaction.Commit();
        return version;
    }

    private static void ValidatePublicLeaderboardSnapshot(PublicLeaderboardCandidate candidate)
    {
        if (string.IsNullOrWhiteSpace(candidate.SeasonId))
            throw new InvalidOperationException("排位榜候选快照缺少赛季");
        if (candidate.GeneratedAtUtc.Kind != DateTimeKind.Utc)
            throw new InvalidOperationException("排位榜候选快照时间必须为 UTC");

        var accountKeys = new HashSet<string>(StringComparer.Ordinal);
        for (var index = 0; index < candidate.Items.Count; index++)
        {
            var entry = candidate.Items[index];
            if (!accountKeys.Add(entry.AccountKey))
                throw new InvalidOperationException("排位榜候选快照包含重复玩家");
            if (entry.Item.Rank != index + 1 || entry.Item.FactionRank <= 0 || entry.Item.IsCurrentPlayer)
                throw new InvalidOperationException("排位榜候选快照名次不完整");
        }

        var factions = new HashSet<string>(StringComparer.Ordinal);
        foreach (var standing in candidate.FactionStandings)
        {
            if (!factions.Add(standing.Faction) || standing.Rank <= 0)
                throw new InvalidOperationException("排位榜候选快照阵营汇总不完整");
        }
    }

    private int? FactionRank(
        SqliteConnection connection,
        Season season,
        Profile profile,
        string? faction,
        SqliteTransaction? transaction = null)
    {
        if (faction is null || (!season.IsHunter && profile.PlacementGames < PlacementRequired)) return null;
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = $"""
            SELECT COUNT(*) + 1
            FROM rank_profiles p
            JOIN {AffiliationTable(season)} f ON f.account_key=p.account_key
            WHERE p.season_id=$season AND f.faction=$faction AND p.placement_games >= $placements
              AND (
                p.rank_points > $points
                OR (p.rank_points = $points AND (p.rating - 2 * p.rating_deviation) > $conservativeRating)
                OR (p.rank_points = $points AND (p.rating - 2 * p.rating_deviation) = $conservativeRating AND p.updated_at_utc < $updated)
                OR (p.rank_points = $points AND (p.rating - 2 * p.rating_deviation) = $conservativeRating AND p.updated_at_utc = $updated AND p.account_key < $key)
              );
            """;
        command.Parameters.AddWithValue("$season", season.Id);
        command.Parameters.AddWithValue("$faction", faction);
        command.Parameters.AddWithValue("$placements", season.IsHunter ? 0 : PlacementRequired);
        command.Parameters.AddWithValue("$points", profile.RankPoints);
        command.Parameters.AddWithValue("$conservativeRating", profile.Rating - 2 * profile.RatingDeviation);
        command.Parameters.AddWithValue("$updated", profile.UpdatedAtUtc.ToString("O", CultureInfo.InvariantCulture));
        command.Parameters.AddWithValue("$key", profile.AccountKey);
        return Convert.ToInt32(command.ExecuteScalar(), CultureInfo.InvariantCulture);
    }

    private Profile LoadOrCreate(SqliteConnection connection, SqliteTransaction transaction, Season season,
        string account, string displayName)
    {
        var key = HashAccount(account);
        using (var read = connection.CreateCommand())
        {
            read.Transaction = transaction;
            read.CommandText = """
                SELECT display_name, rating, rating_deviation, volatility, rank_points,
                       highest_rank_points, placement_games, games, wins, losses, updated_at_utc
                FROM rank_profiles WHERE season_id=$season AND account_key=$key;
                """;
            read.Parameters.AddWithValue("$season", season.Id);
            read.Parameters.AddWithValue("$key", key);
            using var reader = read.ExecuteReader();
            if (reader.Read())
                return new Profile(season.Id, key, reader.GetString(0), reader.GetDouble(1), reader.GetDouble(2),
                    reader.GetDouble(3), reader.GetInt32(4), reader.GetInt32(5), reader.GetInt32(6),
                    reader.GetInt32(7), reader.GetInt32(8), reader.GetInt32(9),
                    DateTime.Parse(reader.GetString(10), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind));
        }

        var created = new Profile(season.Id, key, displayName, InitialRating, InitialDeviation,
            InitialVolatility, 0, 0, season.IsHunter ? PlacementRequired : 0, 0, 0, 0, DateTime.UtcNow);
        if (season.IsHunter || season == BountySeason)
            created = InheritRating(connection, transaction, created, includeHunterSeason: season == BountySeason);
        Save(connection, transaction, created);
        return created;
    }

    private static void Save(SqliteConnection connection, SqliteTransaction transaction, Profile profile)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO rank_profiles (
                season_id, account_key, display_name, rating, rating_deviation, volatility,
                rank_points, highest_rank_points, placement_games, games, wins, losses, updated_at_utc)
            VALUES ($season,$key,$name,$rating,$rd,$volatility,$rp,$highest,$placements,$games,$wins,$losses,$updated)
            ON CONFLICT(season_id, account_key) DO UPDATE SET
                display_name=excluded.display_name, rating=excluded.rating,
                rating_deviation=excluded.rating_deviation, volatility=excluded.volatility,
                rank_points=excluded.rank_points, highest_rank_points=excluded.highest_rank_points,
                placement_games=excluded.placement_games, games=excluded.games,
                wins=excluded.wins, losses=excluded.losses, updated_at_utc=excluded.updated_at_utc;
            """;
        command.Parameters.AddWithValue("$season", profile.SeasonId);
        command.Parameters.AddWithValue("$key", profile.AccountKey);
        command.Parameters.AddWithValue("$name", profile.DisplayName);
        command.Parameters.AddWithValue("$rating", profile.Rating);
        command.Parameters.AddWithValue("$rd", profile.RatingDeviation);
        command.Parameters.AddWithValue("$volatility", profile.Volatility);
        command.Parameters.AddWithValue("$rp", profile.RankPoints);
        command.Parameters.AddWithValue("$highest", profile.HighestRankPoints);
        command.Parameters.AddWithValue("$placements", profile.PlacementGames);
        command.Parameters.AddWithValue("$games", profile.Games);
        command.Parameters.AddWithValue("$wins", profile.Wins);
        command.Parameters.AddWithValue("$losses", profile.Losses);
        command.Parameters.AddWithValue("$updated", profile.UpdatedAtUtc.ToString("O", CultureInfo.InvariantCulture));
        command.ExecuteNonQuery();
    }

    private static bool MatchExists(SqliteConnection connection, SqliteTransaction transaction, string matchId)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT 1 FROM ranked_matches WHERE match_id=$match LIMIT 1;";
        command.Parameters.AddWithValue("$match", matchId);
        return command.ExecuteScalar() is not null;
    }

    /// <summary>读取本赛季从最新一局向前连续获胜的场数；一场失利即中断。</summary>
    private static int CurrentWinStreak(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string seasonId,
        string accountKey)
        => CurrentResultStreak(connection, transaction, seasonId, accountKey, countWins: true);

    private static int CurrentResultStreak(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string seasonId,
        string accountKey,
        bool countWins)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            SELECT winner_index, player0_key, player1_key
            FROM ranked_matches
            WHERE season_id=$season AND (player0_key=$key OR player1_key=$key)
            ORDER BY ended_at_utc DESC, rowid DESC;
            """;
        command.Parameters.AddWithValue("$season", seasonId);
        command.Parameters.AddWithValue("$key", accountKey);

        using var reader = command.ExecuteReader();
        var streak = 0;
        while (reader.Read())
        {
            var winnerIndex = reader.GetInt32(0);
            var won = (winnerIndex == 0 && string.Equals(reader.GetString(1), accountKey, StringComparison.Ordinal))
                || (winnerIndex == 1 && string.Equals(reader.GetString(2), accountKey, StringComparison.Ordinal));
            if (won != countWins) break;
            streak++;
        }
        return streak;
    }

    /// <summary>读取本赛季从最新一局向前连续失败的场数；一场胜利即中断。</summary>
    private static int CurrentLossStreak(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string seasonId,
        string accountKey)
        => CurrentResultStreak(connection, transaction, seasonId, accountKey, countWins: false);

    private static void InsertMatch(SqliteConnection connection, SqliteTransaction transaction, string matchId,
        string seasonId, DateTime endedAtUtc, string p0, string p1, int winner, int delta0, int delta1)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO ranked_matches(match_id,season_id,ended_at_utc,player0_key,player1_key,winner_index,player0_rp_delta,player1_rp_delta)
            VALUES($match,$season,$ended,$p0,$p1,$winner,$d0,$d1);
            """;
        command.Parameters.AddWithValue("$match", matchId);
        command.Parameters.AddWithValue("$season", seasonId);
        command.Parameters.AddWithValue("$ended", endedAtUtc.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture));
        command.Parameters.AddWithValue("$p0", p0);
        command.Parameters.AddWithValue("$p1", p1);
        command.Parameters.AddWithValue("$winner", winner);
        command.Parameters.AddWithValue("$d0", delta0);
        command.Parameters.AddWithValue("$d1", delta1);
        command.ExecuteNonQuery();
    }

    private static void InsertEvent(SqliteConnection connection, SqliteTransaction transaction, string matchId,
        string seasonId, Profile before, Profile after, DateTime endedAtUtc)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO rank_rating_events(match_id,season_id,account_key,rating_before,rating_after,rp_before,rp_after,created_at_utc)
            VALUES($match,$season,$key,$rb,$ra,$pb,$pa,$created);
            """;
        command.Parameters.AddWithValue("$match", matchId);
        command.Parameters.AddWithValue("$season", seasonId);
        command.Parameters.AddWithValue("$key", before.AccountKey);
        command.Parameters.AddWithValue("$rb", before.Rating);
        command.Parameters.AddWithValue("$ra", after.Rating);
        command.Parameters.AddWithValue("$pb", before.RankPoints);
        command.Parameters.AddWithValue("$pa", after.RankPoints);
        command.Parameters.AddWithValue("$created", endedAtUtc.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture));
        command.ExecuteNonQuery();
    }

    private SqliteConnection Open()
    {
        var connection = new SqliteConnection(_connectionString);
        connection.Open();
        return connection;
    }

    private static string HashAccount(string account)
        => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(account.Trim().ToUpperInvariant()))).ToLowerInvariant();

    private sealed record Season(string Id, DateTime StartsAtUtc, DateTime EndsAtUtc, bool IsHunter = false);
    private sealed record RealtimePlayer(Profile Profile, Season Season, string? Faction, int? FactionRank);
    private sealed record RankedLeaderboardEntry(
        string AccountKey,
        string DisplayName,
        int RankPoints,
        int Games,
        int Wins,
        string Faction,
        int GlobalRank,
        int FactionRank);
    private sealed record CachedRankLeaderboardItem(string AccountKey, RankLeaderboardItem Item);
    private sealed record PublicLeaderboardCandidate(
        string SeasonId,
        DateTime GeneratedAtUtc,
        IReadOnlyList<CachedRankLeaderboardItem> Items,
        IReadOnlyList<FactionStanding> FactionStandings)
    {
        public long SeasonTitleEquipmentRevision { get; init; }
    }
    private sealed record PublicLeaderboardSnapshot(
        string SeasonId,
        long Version,
        DateTime GeneratedAtUtc,
        IReadOnlyList<CachedRankLeaderboardItem> Items,
        IReadOnlyList<FactionStanding> FactionStandings)
    {
        public long SeasonTitleEquipmentRevision { get; init; }
    }
    private sealed record RatingUpdate(double Rating, double Deviation, double Volatility);
    private sealed record SettlementRules(
        int BaseDelta,
        int WinStreakCap,
        int LossStreakCap,
        int RankDifferenceCap);
    private sealed record RankPointCalculation(
        int BaseDelta,
        int StreakAdjustment,
        int WinStreakEndedBounty,
        int RankDifference,
        int RankDifferenceAdjustment,
        int IntendedDelta,
        int ResultStreak,
        bool Won,
        bool FormulaApplied);
    private sealed record Profile(
        string SeasonId, string AccountKey, string DisplayName,
        double Rating, double RatingDeviation, double Volatility,
        int RankPoints, int HighestRankPoints, int PlacementGames,
        int Games, int Wins, int Losses, DateTime UpdatedAtUtc);
}
