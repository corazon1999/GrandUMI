using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Persistence;

internal sealed record PlayerPrivacy(bool Invisible, string Region, string[] Links);
internal sealed record FriendSharing(bool Stats, bool Links);
internal sealed record FriendCard(FriendSharing Mine, bool CanReadStats, string[] Links);

public sealed partial class PlayerDataStore
{
    // 只允许玩家自选的地区代码，不从网络、账号或系统区域推导。
    internal static readonly string[] RegionCodes = (
        "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
        "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
        "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
        "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ " +
        "NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
        "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
        "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").Split(' ');

    private static void InitializePlayerPrivacy(SqliteConnection connection)
    {
        using var command = connection.CreateCommand();
        command.CommandText = """
            CREATE TABLE IF NOT EXISTS player_privacy (
                player_id INTEGER PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
                invisible INTEGER NOT NULL,
                region TEXT NOT NULL,
                links_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS friend_sharing (
                player_low_id INTEGER NOT NULL,
                player_high_id INTEGER NOT NULL,
                owner_id INTEGER NOT NULL,
                share_stats INTEGER NOT NULL,
                share_links INTEGER NOT NULL,
                PRIMARY KEY(player_low_id,player_high_id,owner_id),
                FOREIGN KEY(player_low_id,player_high_id)
                    REFERENCES friendships(player_low_id,player_high_id) ON DELETE CASCADE,
                CHECK(owner_id IN (player_low_id,player_high_id))
            );
            CREATE INDEX IF NOT EXISTS ix_friend_sharing_links ON friend_sharing(owner_id) WHERE share_links=1;
            """;
        command.ExecuteNonQuery();
    }

    internal bool IsInvisible(string account)
    {
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT invisible FROM player_privacy JOIN players ON players.id=player_id WHERE account_key=$key;
            """;
        command.Parameters.AddWithValue("$key", NormalizeAccountKey(account));
        return command.ExecuteScalar() is long value && value != 0;
    }

    internal PlayerPrivacy GetPrivacy(string account)
    {
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT invisible,region,links_json FROM player_privacy
            JOIN players ON players.id=player_id WHERE account_key=$key;
            """;
        command.Parameters.AddWithValue("$key", NormalizeAccountKey(account));
        using var reader = command.ExecuteReader();
        return reader.Read()
            ? new PlayerPrivacy(reader.GetBoolean(0), reader.GetString(1), ReadLinks(reader.GetString(2)))
            : new PlayerPrivacy(false, "", []);
    }

    private static string[] ReadLinks(string json) => JsonSerializer.Deserialize<string[]>(json) ?? [];

    internal PlayerPrivacy SavePrivacy(string account, PlayerPrivacy value)
    {
        if (value.Region != "" && !RegionCodes.Contains(value.Region))
            throw new PlayerDataValidationException("请选择有效的国家或地区。");
        if (value.Links.Length > 3)
            throw new PlayerDataValidationException("最多填写 3 个社交链接。");
        var links = value.Links.Select(NormalizeSocialLink).Distinct(StringComparer.Ordinal).ToArray();
        using var connection = OpenConnection();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO player_privacy(player_id,invisible,region,links_json)
            VALUES($id,$invisible,$region,$links)
            ON CONFLICT(player_id) DO UPDATE SET
                invisible=excluded.invisible, region=excluded.region, links_json=excluded.links_json;
            """;
        command.Parameters.AddWithValue("$id", RequirePlayerId(connection, transaction, account));
        command.Parameters.AddWithValue("$invisible", value.Invisible);
        command.Parameters.AddWithValue("$region", value.Region);
        command.Parameters.AddWithValue("$links", JsonSerializer.Serialize(links));
        command.ExecuteNonQuery();
        transaction.Commit();
        return value with { Links = links };
    }

    private static string NormalizeSocialLink(string link)
    {
        if (string.IsNullOrWhiteSpace(link) || link.Length > 256 || link.Any(char.IsControl)
            || !Uri.TryCreate(link.Trim(), UriKind.Absolute, out var uri)
            || uri.Scheme != Uri.UriSchemeHttps || !uri.IsDefaultPort || uri.UserInfo.Length > 0
            || uri.AbsolutePath == "/" || uri.IdnHost is not
                ("space.bilibili.com" or "weibo.com" or "www.weibo.com" or "www.douyin.com"
                or "www.xiaohongshu.com" or "x.com" or "twitter.com" or "discord.com"
                or "www.youtube.com" or "www.instagram.com" or "www.twitch.tv" or "github.com"))
            throw new PlayerDataValidationException("请填写支持平台的 HTTPS 个人主页链接，每条最长 256 字。");
        // 主页地址不保留分享追踪参数和片段，也不接受带外跳目标的链接。
        var path = uri.GetLeftPart(UriPartial.Path);
        if (path.Length > 256 || uri.Segments.Any(s => s.TrimEnd('/').Equals("redirect", StringComparison.OrdinalIgnoreCase)))
            throw new PlayerDataValidationException("请使用不含跳转参数的社交主页地址。");
        return path;
    }

    internal IReadOnlyList<string> GetSocialLinkViewers(string account)
    {
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT viewer.account FROM friend_sharing s
            JOIN players owner ON owner.id=s.owner_id
            JOIN players viewer ON viewer.id=CASE WHEN owner.id=s.player_low_id THEN s.player_high_id ELSE s.player_low_id END
            WHERE owner.account_key=$key AND s.share_links=1;
            """;
        command.Parameters.AddWithValue("$key", NormalizeAccountKey(account));
        var viewers = new List<string>();
        using var reader = command.ExecuteReader();
        while (reader.Read()) viewers.Add(reader.GetString(0));
        return viewers;
    }

    internal IReadOnlyDictionary<string, string> GetPublicRankRegions()
    {
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT account,region FROM player_privacy JOIN players ON players.id=player_id WHERE region<>'';
            """;
        var regions = new Dictionary<string, string>(StringComparer.Ordinal);
        using var reader = command.ExecuteReader();
        while (reader.Read()) regions[HashLeaderStatsAccount(reader.GetString(0))] = reader.GetString(1);
        return regions;
    }

    // 本人只能修改自己给对方的授权。反方向的授权只用于本次服务端裁剪。
    internal FriendCard GetFriendCard(string viewer, string other, FriendSharing? update = null)
    {
        using var connection = OpenConnection();
        using var transaction = connection.BeginTransaction(deferred: update is null);
        var me = RequirePlayerId(connection, transaction, viewer);
        var target = FindPlayerId(connection, transaction, NormalizeAccountKey(other));
        var (low, high) = OrderedPair(me, target ?? me);
        if (target is null || me == target || !FriendshipExists(connection, transaction, low, high)
            || BlockRelationshipExists(connection, transaction, me, target.Value))
            throw new PlayerDataValidationException("只能查看当前好友的资料。");

        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.Parameters.AddWithValue("$low", low);
        command.Parameters.AddWithValue("$high", high);
        command.Parameters.AddWithValue("$me", me);
        if (update is not null)
        {
            command.CommandText = """
                INSERT INTO friend_sharing(player_low_id,player_high_id,owner_id,share_stats,share_links)
                VALUES($low,$high,$me,$stats,$links)
                ON CONFLICT(player_low_id,player_high_id,owner_id) DO UPDATE SET
                    share_stats=excluded.share_stats,share_links=excluded.share_links;
                """;
            command.Parameters.AddWithValue("$stats", update.Stats);
            command.Parameters.AddWithValue("$links", update.Links);
            command.ExecuteNonQuery();
        }

        command.CommandText = """
            SELECT a.share_stats,a.share_links,b.share_stats,p.links_json
            FROM friendships f
            LEFT JOIN friend_sharing a ON a.player_low_id=f.player_low_id AND a.player_high_id=f.player_high_id AND a.owner_id=$me
            LEFT JOIN friend_sharing b ON b.player_low_id=f.player_low_id AND b.player_high_id=f.player_high_id AND b.owner_id=$other
            LEFT JOIN player_privacy p ON p.player_id=$other AND b.share_links=1
            WHERE f.player_low_id=$low AND f.player_high_id=$high;
            """;
        command.Parameters.AddWithValue("$other", target.Value);
        FriendCard card;
        using (var reader = command.ExecuteReader())
        {
            if (!reader.Read()) throw new PlayerDataValidationException("好友关系已变更。");
            card = new FriendCard(new FriendSharing(!reader.IsDBNull(0) && reader.GetBoolean(0), !reader.IsDBNull(1) && reader.GetBoolean(1)),
                !reader.IsDBNull(2) && reader.GetBoolean(2), reader.IsDBNull(3) ? [] : ReadLinks(reader.GetString(3)));
        }
        transaction.Commit();
        return card;
    }
}
