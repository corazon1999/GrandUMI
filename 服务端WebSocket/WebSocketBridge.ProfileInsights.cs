using System.Text;
using System.Text.Json;
using GrandUMI.Game;
using GrandUMI.Game.Ranked;
using GrandUMI.Game.Stats;
using GrandUMI.Persistence;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    private static bool ReadLoginVisibility(string account)
    {
        try { return _playerDataStore.IsInvisible(account); }
        catch (Exception ex)
        {
            LogErr($"读取隐身设置失败，本次会话暂按隐身处理：{ex.Message}");
            return true;
        }
    }

    private static void OnProfileInsights(WsSession session, Dictionary<string, JsonElement> msg)
    {
        const string proto = "MsgProfileInsights";
        var requestId = Str(msg, "requestId");
        if (requestId is not { Length: > 0 and <= 64 }) return;
        try
        {
            if (session.Account is not { } account || !IsCurrentAccountSession(session))
                throw new PlayerDataValidationException("请先登录。");
            var action = Str(msg, "action");
            var allowed = action switch
            {
                "addOpponent" => session.TryConsumeRateLimit("friend-request", 4, 0.2),
                "savePrivacy" or "saveSharing" => session.TryConsumeRateLimit("profile-privacy", 5, 0.5),
                _ => session.TryConsumeRateLimit("profile-insights", 10, 1),
            };
            if (!allowed) throw new PlayerDataValidationException("操作过于频繁，请稍后重试。");
            object data = action switch
            {
                "ratings" => ReadDailyRatings(account, msg),
                "rank" => ReadRankInsights(account, msg),
                "privacy" => PrivacyWire(_playerDataStore.GetPrivacy(account)),
                "savePrivacy" => SavePlayerPrivacy(session, account, msg),
                "friend" => ReadFriendCard(account, msg, null),
                "saveSharing" => ReadFriendCard(account, msg,
                    new FriendSharing(RequiredFlag(msg, "stats"), RequiredFlag(msg, "links"))),
                "addOpponent" => new { accepted = SubmitFriendRequest(session,
                    ResolveSettlementOpponent(session, Str(msg, "roomId"))).AutoAccepted },
                _ => throw new PlayerDataValidationException("未知的个人资料操作。"),
            };
            Send(session.SessionId, new { proto, requestId, result = true, data });
        }
        catch (Exception ex)
        {
            if (ex is not PlayerDataValidationException) LogErr($"个人资料处理失败：{ex.Message}");
            var error = ex is PlayerDataValidationException ? ex.Message : "个人资料暂时不可用，请稍后重试。";
            Send(session.SessionId, new { proto, requestId, result = false, error });
        }
    }

    private static bool RequiredFlag(Dictionary<string, JsonElement> msg, string key)
        => msg.TryGetValue(key, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? value.GetBoolean() : throw new PlayerDataValidationException("请检查隐私选项。");

    private static object ReadDailyRatings(string account, Dictionary<string, JsonElement> msg)
    {
        var store = RankedStore.ForMode(RankedModeWire.Parse(Str(msg, "mode")));
        var days = store.GetDailyRatings(account, DateTime.UtcNow);
        return new { days = days.Select(x => new { day = x.Day, before = x.Before, after = x.After, games = x.Games }) };
    }

    private static object ReadRankInsights(string account, Dictionary<string, JsonElement> msg)
    {
        var store = RankedStore.ForMode(RankedModeWire.Parse(Str(msg, "mode")));
        var region = Str(msg, "region") ?? "";
        if (region.Length > 0 && !PlayerDataStore.RegionCodes.Contains(region))
            throw new PlayerDataValidationException("请选择有效的国家或地区。");
        var result = store.GetRankInsights(account, _playerDataStore.GetPublicRankRegions(), region, DateTime.UtcNow);
        return new
        {
            regions = result.Regions,
            population = result.Population.Select(x => new { tier = x.Tier, count = x.Count }),
            players = RankWire.Leaderboard(result.Players),
            generatedAtUtc = result.GeneratedAtUtc,
        };
    }

    private static object PrivacyWire(PlayerPrivacy settings)
        => new { invisible = settings.Invisible, region = settings.Region, links = settings.Links, regions = PlayerDataStore.RegionCodes };

    private static object SavePlayerPrivacy(WsSession session, string account, Dictionary<string, JsonElement> msg)
    {
        if (Str(msg, "region") is not { } region || !msg.TryGetValue("links", out var links)
            || links.ValueKind != JsonValueKind.Array || links.GetArrayLength() > 3
            || links.EnumerateArray().Any(x => x.ValueKind != JsonValueKind.String))
            throw new PlayerDataValidationException("请检查地区和社交链接。");
        var before = _playerDataStore.GetPrivacy(account);
        var wasInvisible = session.Invisible;
        var value = _playerDataStore.SavePrivacy(account, new PlayerPrivacy(RequiredFlag(msg, "invisible"),
            region, links.EnumerateArray().Select(x => x.GetString()!).ToArray()));
        session.Invisible = value.Invisible;
        if (wasInvisible != value.Invisible)
        {
            BroadcastOnlineCount();
            PushFriendPresenceToFriends(account);
        }
        if (!value.Links.SequenceEqual(before.Links))
        {
            foreach (var viewer in _playerDataStore.GetSocialLinkViewers(account))
                InvalidateFriendCard(viewer, account);
        }
        return PrivacyWire(value);
    }

    private static void InvalidateFriendCard(string viewer, string account)
    {
        if (TryGetActiveSession(viewer, out var target))
            Send(target.SessionId, new { proto = "MsgFriendCardChanged", account });
    }

    private static object ReadFriendCard(string account, Dictionary<string, JsonElement> msg, FriendSharing? update)
    {
        var other = (Str(msg, "friend") ?? "").Trim().Normalize(NormalizationForm.FormKC);
        var card = _playerDataStore.GetFriendCard(account, other, update);
        var mine = new { stats = card.Mine.Stats, links = card.Mine.Links };
        if (update is not null)
        {
            InvalidateFriendCard(other, account);
            return new { mine };
        }
        object? stats = null;
        if (card.CanReadStats)
        {
            var profile = LeaderStatsStore.Default.GetPlayerProfile(other, "30d");
            stats = new { games = profile.Games, wins = profile.Wins, losses = profile.Losses };
        }
        return new { mine, stats, links = card.Links };
    }

    private static FriendMutationResult SubmitFriendRequest(WsSession session, string target)
    {
        var result = _playerDataStore.SendFriendRequest(session.Account!, target);
        SendFriendData(session, result.Snapshot);
        PushFriendDataToAccount(result.OtherAccount, result.AutoAccepted
            ? $"你和 {session.PlayerName ?? session.Account} 已成为好友"
            : $"收到来自 {session.PlayerName ?? session.Account} 的好友申请");
        return result;
    }

    // 房间回收后仍可使用本会话的结算记录，绝不接受客户端传入的对手账号。
    internal static string ResolveSettlementOpponent(WsSession session, string? roomId)
    {
        if (session.Account is { } account && !string.IsNullOrWhiteSpace(roomId))
        {
            var room = GameRoomManager.GetRoomBySession(session.SessionId);
            if (room is not null && room.RoomId == roomId && room.MatchKind != MatchKind.Bot && room.Engine.State.IsGameOver)
            {
                var seat = Array.IndexOf(room.PlayerSessionIds, session.SessionId);
                if (seat is 0 or 1 && string.Equals(room.PlayerAccounts[seat], account, StringComparison.OrdinalIgnoreCase))
                    return room.PlayerAccounts[1 - seat];
            }
            if (TryGetRecentOpponentContext(session.SessionId, out var recent)
                && recent.RoomId == roomId && recent.MatchKind != nameof(MatchKind.Bot)
                && string.Equals(recent.PlayerAccount, account, StringComparison.OrdinalIgnoreCase))
                return recent.OpponentAccount;
        }
        throw new PlayerDataValidationException("本局对手信息已失效，请通过好友搜索添加。");
    }
}
