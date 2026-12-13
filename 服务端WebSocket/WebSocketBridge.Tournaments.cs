using System.Text.Json;
using System.Collections.Concurrent;
using GrandUMI.Diagnostics;
using GrandUMI.Effects.Rules;
using GrandUMI.Game;
using GrandUMI.Game.Tournaments;
using GrandUMI.Game.Validation;
using GrandUMI.Persistence;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    private sealed record TournamentContactsCache(string Signature, long ExpiresAt, IReadOnlyList<TournamentContact> Contacts);
    private static readonly ConcurrentDictionary<string, TournamentContactsCache> TournamentContactsByRoom = new();

    private static CardContentRelease TournamentContent(Tournament tournament) =>
        CardContentReleases.ForTournament(tournament.RulesetId, tournament.RulesetHash, tournament.ContentRelease);

    private static async Task OnTournamentAsync(WsSession session, Dictionary<string, JsonElement> message)
    {
        var started = LatencyDiagnostics.Start();
        var request = new TournamentCommand { RequestId = Str(message, "requestId") ?? "" };
        try
        {
            request = JsonSerializer.Deserialize<TournamentCommand>(JsonSerializer.Serialize(message), TournamentStore.JsonOptions) ?? request;
            if (!TryRequirePlayer(session)) return;
            if (!session.TryConsumeRateLimit("tournaments", 15, 3)) throw new InvalidOperationException("赛事操作过于频繁，请稍后重试。");
            var store = TournamentRuntime.Store ?? throw new InvalidOperationException("赛事服务尚未就绪。");
            var actor = session.Account!; var admin = AdministratorPolicy.IsAuthorized(actor);
            if (request.Action is "reminderStatus" or "enableReminders" or "disableReminders")
            {
                HandleEventReminders(session, store, actor, request);
                return;
            }
            if (!string.IsNullOrEmpty(request.EntryCode) && !session.TryConsumeRateLimit("tournament-code", 6, 0.1))
                throw new InvalidOperationException("口令尝试过于频繁，请稍后重试。");
            if (request.Action == "list")
            {
                var visible = store.ReadAll(admin && request.IncludeArchived).Where(t => TournamentStore.CanView(t, actor, admin)).ToArray();
                var owners = _qqAccessStore.ReadTournamentContacts(visible.Select(t => t.Owner));
                var list = visible.Select(t => new
                {
                    t.Id, t.Name, t.OwnerName, t.Owner, t.Status, t.ArchivedAt, t.Capacity, t.Format, t.StartsAt, t.RegistrationOpensAt, t.RegistrationClosesAt,
                    t.BestOf, t.SwissRounds,
                    ownerQq = owners.GetValueOrDefault(t.Owner)?.Qq,
                    t.EventRules.RequiresCode, t.EventRules.AutoStart,
                    registered = t.Entrants.Count(e => e.Status is "registered" or "active"),
                    mine = t.Owner.Equals(actor, StringComparison.OrdinalIgnoreCase) || t.Entrants.Any(e => e.Account.Equals(actor, StringComparison.OrdinalIgnoreCase)),
                    canManage = TournamentStore.CanManage(t, actor, admin), t.Revision,
                }).ToArray();
                SendTournamentWire(session.SessionId, new { proto = "MsgTournament", request.RequestId, result = true, items = list, canReview = admin }); return;
            }
            if (request.Action == "replay")
            {
                if (!IsCurrentAccountSession(session)) throw new InvalidOperationException("登录状态已变化，请重新登录。");
                if (!session.TryConsumeRateLimit("tournament-replay-load", capacity: 5, refillPerSecond: 0.5))
                    throw new InvalidOperationException("读取录像过于频繁，请稍后重试。");
                var replay = LoadTournamentTableReplay(store.Read(request.Id), actor, admin, request.TableId, _cloudReplayStore, request.GameNumber);
                Send(session.SessionId, new { proto = "MsgTournament", request.RequestId, result = true, replay });
                return;
            }
            if (request.Action is "detail" or "previewEnd")
            {
                var current = store.Read(request.Id);
                if (!TournamentStore.CanView(current, actor, admin))
                {
                    SendTournamentWire(session.SessionId, new { proto = "MsgTournament", request.RequestId, result = false,
                        accessDenied = true, logStr = "没有查看本场赛事的权限。" });
                    return;
                }
                if (request.Action == "detail" && request.Revision == current.Revision)
                {
                    SendTournamentWire(session.SessionId, new { proto = "MsgTournament", request.RequestId, result = true,
                        unchanged = true, serverNow = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
                    return;
                }
                if (request.Action == "previewEnd" && (!TournamentStore.CanManage(current, actor, admin) || current.CurrentRound is not { Stage: "swiss", Status: "live" }))
                    throw new InvalidOperationException("当前不能主动结束瑞士轮。");
                var roundsFrom = 0;
                // 已翻篇的轮次不再改变，仍重发客户端上次看到的最后一轮，以补齐推进前的结算。
                if (request.Action == "detail" && request.KnownRoundCount is > 1 && request.KnownRoundCount <= current.Rounds.Count)
                    roundsFrom = request.KnownRoundCount.Value - 1;
                SendTournament(session, current, request.RequestId, request.Action == "previewEnd" ? TournamentStore.EndToken(current, actor) : null, roundsFrom);
                return;
            }
            StoredDeck? deck = null;
            string? validatedRegistrationFormat = null;
            if (request.Action == "register")
            {
                var current = store.Read(request.Id);
                if (!TournamentStore.CanView(current, actor, admin)) throw new InvalidOperationException("没有查看本场赛事的权限。");
                deck = _playerDataStore.FindSavedDeck(actor, request.DeckName) ?? throw new InvalidOperationException("云端卡组不存在，请先保存卡组。");
                validatedRegistrationFormat = current.Format;
                var raw = string.Join('\n', new[] { deck.Leader }.Concat(deck.Cards));
                var validation = DeckValidator.Validate(raw, current.Format == "standard" ? DeckValidator.FormatStandard : DeckValidator.FormatPublicUnrestricted,
                    DateTime.UtcNow, TournamentContent(current).Rules);
                if (!validation.Ok) throw new InvalidOperationException(validation.Reason);
            }
            if (request.Action is "apply" or "edit" or "approve")
            {
                var directory = _playerDataStore.GetPlayerDirectoryEntries();
                foreach (var account in request.Managers.Concat(request.Judges))
                    if (!directory.Any(p => p.Account.Equals(account.Trim(), StringComparison.OrdinalIgnoreCase)))
                        throw new InvalidOperationException($"管理或裁判账号不存在：{account}");
            }
            if (request.Action == "openRound")
            {
                var current = store.Read(request.Id);
                if (!TournamentStore.CanView(current, actor, admin)) throw new InvalidOperationException("没有查看本场赛事的权限。");
                if (!TournamentStore.CanHost(current, actor, admin)) throw new InvalidOperationException("没有开启轮次的权限。");
                ValidateTournamentStartDecks(current);
            }
            var changed = await TournamentRuntime.ExecuteAsync(() =>
            {
                if (!IsCurrentAccountSession(session)) throw new InvalidOperationException("登录状态已变化，请重新登录。");
                var content = CardContentReleases.ForNewRoom(null);
                return store.Execute(actor, session.PlayerName ?? actor, admin, request, deck,
                    rulesetId: content.Rules.Id, rulesetHash: content.Rules.ManifestHash,
                    validatedRegistrationFormat: validatedRegistrationFormat, contentRelease: content.Id);
            }, request.Action);
            if (request.CompactResponse && TournamentStore.IsParticipantWrite(request.Action))
                SendTournamentWire(session.SessionId, BuildTournamentParticipantResponse(changed, actor, request));
            else
                SendTournament(session, changed, request.RequestId);
            if (request.Action == "seat" && changed.CurrentRound?.Tables.Any(table => table.Id == request.TableId && table.Status == "starting") == true)
                TournamentRuntime.RequestRoomStarts();
            SendTournamentNotice(changed, request.Action, request.TableId);
        }
        catch (Exception ex)
        {
            SendTournamentWire(session.SessionId, new { proto = "MsgTournament", request.RequestId, result = false,
                logStr = ex is InvalidOperationException or ArgumentException or CloudReplayException ? ex.Message : "赛事操作暂未完成，请刷新后重试。" });
            if (ex is not (InvalidOperationException or ArgumentException or CloudReplayException)) LogErr($"赛事操作失败：{ex}");
        }
        finally
        {
            var stage = request.Action switch
            {
                "list" => "赛事列表", "detail" => "赛事详情", "register" => "赛事报名",
                "checkin" => "赛事签到", "seat" => "赛事落座", _ => "赛事其他请求",
            };
            LatencyDiagnostics.Observe(stage, started);
        }
    }

    internal static JsonElement LoadTournamentTableReplay(
        Tournament tournament, string actor, bool admin, string tableId, CloudReplayStore? replayStore, int? gameNumber = null)
    {
        if (!TournamentStore.CanHost(tournament, actor, admin))
            throw new InvalidOperationException("仅本场赛事的举办者、赛事管理员或平台管理员可以获取录像。");
        if (!TournamentStore.CanView(tournament, actor, admin))
            throw new InvalidOperationException("没有查看本场赛事的权限。");
        var table = tournament.Rounds.SelectMany(round => round.Tables).FirstOrDefault(entry => entry.Id == tableId)
            ?? throw new InvalidOperationException("未找到本场赛事的比赛桌。");
        if (table.Status is not ("finished" or "manual"))
            throw new InvalidOperationException("请在本桌对局结束后获取录像。");
        if (table.RoomId is not { Length: > 0 } roomId || table.Player0 is not { Length: > 0 } player0
            || table.Player1 is not { Length: > 0 } player1)
            throw new InvalidOperationException("本桌没有可回放的对局。");
        if (gameNumber is int number)
        {
            if (number < 1 || number > table.Games.Count) throw new InvalidOperationException("本桌没有该局录像。");
            roomId = table.Games[number - 1].RoomId;
        }
        if (replayStore is null)
            throw new InvalidOperationException("云回放服务暂不可用。");
        return replayStore.LoadTournamentReplay(roomId, player0, player1);
    }

    internal static object BuildTournamentParticipantResponse(Tournament t, string actor, TournamentCommand request)
    {
        var own = t.Entrants.FirstOrDefault(e => e.Account.Equals(actor, StringComparison.OrdinalIgnoreCase));
        var table = request.Action == "seat" ? t.CurrentRound?.Tables.FirstOrDefault(entry => entry.Id == request.TableId &&
            (string.Equals(entry.Player0, actor, StringComparison.OrdinalIgnoreCase) || string.Equals(entry.Player1, actor, StringComparison.OrdinalIgnoreCase))) : null;
        return new { proto = "MsgTournament", request.RequestId, result = true, serverNow = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            participant = new { t.Id, t.Revision, mine = TournamentOwnEntry(own), table } };
    }

    private static object? TournamentOwnEntry(TournamentEntrant? own)
        => own is null ? null : new { own.Account, own.Status, own.CheckedIn, own.LeaveReason, deckName = own.Deck.Name, own.DeckRaw };

    private static void SendTournament(WsSession session, Tournament t, string requestId, string? confirmationToken = null, int roundsFrom = 0)
        => Send(session.SessionId, BuildTournamentResponse(t, session.Account!, AdministratorPolicy.IsAuthorized(session.Account), requestId, confirmationToken,
            ReadTournamentContacts(t, includeAudit: TournamentStore.CanJudge(t, session.Account!, AdministratorPolicy.IsAuthorized(session.Account))
                || t.Owner.Equals(session.Account, StringComparison.OrdinalIgnoreCase)),
            TournamentRuntime.Store!.ReadReputation(session.Account!), TournamentRuntime.Store.ReadReputationHistory(session.Account!), roundsFrom));

    private static IReadOnlyList<TournamentContact> ReadTournamentContacts(Tournament t, IEnumerable<WsSession>? audience = null,
        bool includeAudit = false, TournamentTable? table = null)
    {
        var names = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) { [t.Owner] = t.OwnerName };
        foreach (var entrant in t.Entrants)
            if (table is null || entrant.Account == table.Player0 || entrant.Account == table.Player1)
                names[entrant.Account] = entrant.Name;
        foreach (var account in t.Managers.Concat(t.Judges).Concat(includeAudit ? t.Audit.Select(a => a.Actor) : []))
            names.TryAdd(account, account == "system" ? "系统" : account);
        if (audience is not null)
            foreach (var session in audience.Where(s => s.Account is not null)) names.TryAdd(session.Account!, session.PlayerName ?? session.Account!);
        var contacts = _qqAccessStore.ReadTournamentContacts(names.Keys);
        return names.Select(pair => new TournamentContact(pair.Key,
            contacts.TryGetValue(pair.Key, out var contact) && string.Equals(pair.Key, pair.Value, StringComparison.OrdinalIgnoreCase)
                ? contact.Name : pair.Value,
            contacts.GetValueOrDefault(pair.Key)?.Qq)).ToArray();
    }

    private static void SendTournamentWire(string sessionId, object payload)
        => Send(sessionId, JsonSerializer.SerializeToElement(payload, TournamentStore.JsonOptions));

    internal static void SendTournamentOverdueNotice(Tournament t, TournamentTable table)
    {
        var accounts = t.Managers.Concat(t.Judges).Append(t.Owner).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var target in SnapshotCurrentAccountSessions().Where(s => s.Account is not null && accounts.Contains(s.Account)))
            SendTournamentWire(target.SessionId, new { proto = "MsgTournamentNotice", tournamentId = t.Id, tableId = table.Id,
                kind = "timeExpired", logStr = $"【{t.Name}】第{table.Number}桌{(table.StartedAt is null ? "落座" : "对局")}已超时，请安排继续比赛、调整时间或人工判定；系统不会自动判负。" });
    }

    private static void SendTournamentNotice(Tournament t, string action, string tableId = "")
    {
        var table = t.CurrentRound?.Tables.FirstOrDefault(m => m.Id == tableId);
        var text = action switch
        {
            "apply" or "edit" => "举办申请已提交，等待平台管理员审核。",
            "approve" => "赛事已通过审核，现已公开。",
            "reject" => "赛事申请未通过，请查看审核说明。",
            "openRound" => t.Status == "completed" ? "赛事已结束。" : $"第{t.CurrentRound?.Number}轮对阵已公布。",
            "scheduleStart" => t.EventRules.AutoStart ? "主办方已启用定时开赛。" : "主办方已关闭定时开赛。",
            "endRound" => "当前瑞士轮已主动结束，等待管理员逐桌人工确认结果。",
            "announce" => $"赛事公告：{t.Announcement}",
            "cancel" => $"赛事已取消：{t.Announcement}",
            "reschedule" => $"计划开赛时间已调整为{DateTimeOffset.FromUnixTimeMilliseconds(t.StartsAt).ToOffset(TimeSpan.FromHours(8)):MM-dd HH:mm}（北京时间），请查看最新报名截止时间。",
            "removeEntrant" => "参赛名单已调整，请查看选手状态及移出或退赛原因。",
            "adjustTableTime" when table is not null => $"第{table.Number}桌计时已调整为{(table.TimeLimitMs == 0 ? "不限时" : $"剩余{table.TimeLimitMs / 60_000.0:0.##}分钟")}，请查看最新计时。",
            "adjudicate" when table is not null => $"第{table.Number}桌结果已由赛事管理员人工判定，请查看最新结果。",
            _ => null,
        };
        if (text is null) return;
        var players = table is not null && action is "adjustTableTime" or "adjudicate"
            ? new[] { table.Player0, table.Player1 }.OfType<string>() : t.Entrants.Select(e => e.Account);
        var accounts = players.Concat(t.Managers).Concat(t.Judges).Append(t.Owner).ToHashSet(StringComparer.OrdinalIgnoreCase);
        // 待落座选手由专门的提醒发送本轮桌号，避免连续收到两条开轮弹窗。
        if (action == "openRound")
            accounts.ExceptWith(TournamentReminder.Due(t, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Select(n => n.Account));
        foreach (var target in SnapshotCurrentAccountSessions().Where(s => s.Account is not null &&
            (accounts.Contains(s.Account) || action is "apply" or "edit" && AdministratorPolicy.IsAuthorized(s.Account))))
            SendTournamentWire(target.SessionId, new { proto = "MsgTournamentNotice", logStr = $"【{t.Name}】{text}" });
    }

    internal static JsonElement BuildTournamentResponse(Tournament t, string actor, bool admin, string requestId, string? confirmationToken = null,
        IReadOnlyList<TournamentContact>? contacts = null, int reputation = 100, IReadOnlyList<TournamentReputationEntry>? reputationHistory = null, int roundsFrom = 0)
    {
        var canManage = TournamentStore.CanManage(t, actor, admin); var canJudge = TournamentStore.CanJudge(t, actor, admin);
        var hidden = t.EventRules.HideLeaders && t.Rounds.Count == 0;
        var own = t.Entrants.FirstOrDefault(e => e.Account.Equals(actor, StringComparison.OrdinalIgnoreCase));
        return JsonSerializer.SerializeToElement(new { proto = "MsgTournament", requestId, result = true, confirmationToken, roundsFrom,
            tournament = new
            {
                t.Id, t.Revision, t.Name, t.Description, t.Owner, t.OwnerName, t.Status, t.ArchivedAt, t.Capacity, t.Format,
                t.RegistrationOpensAt, t.RegistrationClosesAt, t.StartsAt, t.Rewards, t.Announcement, t.ReviewReason,
                eventRules = EventRulesForViewer(t, actor, admin),
                t.SwissRounds, t.CutSize, t.ConfiguredSwissRounds, t.ConfiguredCutSize, t.Managers, t.Judges, t.RulesetId, t.Champion,
                t.BestOf,
                t.StartedEntrantCount, t.ActualStartedAt,
                t.ResultVisibility, sharingMyAwardDeck = own?.ShareAwardDeck == true,
                canHost = TournamentStore.CanHost(t, actor, admin), reputation, reputationHistory = reputationHistory ?? [],
                contacts = contacts ?? [],
                canManage, canJudge, canReview = admin, canEdit = t.Owner.Equals(actor, StringComparison.OrdinalIgnoreCase) && t.Rounds.Count == 0,
                mine = TournamentOwnEntry(own),
                entrants = t.Entrants.Select(e => new { e.Account, e.Name, e.Status, e.CheckedIn, e.LeaveReason, e.LeftAt,
                    leader = hidden ? "" : e.Deck.Leader, deckRaw = canJudge && !hidden ? e.DeckRaw : null }),
                standings = TournamentStore.Standings(t), rounds = t.Rounds.Skip(roundsFrom),
                appeals = t.Appeals.Where(a => canJudge || a.Account.Equals(actor, StringComparison.OrdinalIgnoreCase)),
                audit = canJudge || t.Owner.Equals(actor, StringComparison.OrdinalIgnoreCase) ? t.Audit.TakeLast(100) : [],
            }, serverNow = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }, TournamentStore.JsonOptions);
    }

    internal static bool CanResumeTournamentTable(TournamentTable table)
        => table.RoomId is { } roomId && GameRoomManager.GetRoom(roomId) is not null
            || FindTournamentSession(table.Player0) is not null && FindTournamentSession(table.Player1) is not null;

    private static WsSession? FindTournamentSession(string? account)
        => account is not null && AccountIndex.TryGetValue(account, out var id)
            && Sessions.TryGetValue(id, out var session) && !session.IsSuperseded
            && string.Equals(session.Account, account, StringComparison.OrdinalIgnoreCase) ? session : null;

    private sealed record TournamentRoomStart(TournamentTable Table, GameRoomManager.RoomEntry? Room, string? Failure);

    internal static void StartTournamentTables(TournamentStore store, Tournament tournament, TournamentRound round,
        ReadOnlySpan<TournamentTable> tables, DateTimeOffset reconnectUntil)
    {
        var roster = tournament.Entrants.ToDictionary(entrant => entrant.Account, StringComparer.OrdinalIgnoreCase);
        var prepared = new List<TournamentRoomStart>(tables.Length);
        foreach (var table in tables)
        {
            if (PrepareTournamentRoom(store, tournament, table, roster, reconnectUntil) is { } start)
                prepared.Add(start);
        }
        if (prepared.Count == 0) return;

        var notifications = new List<(TournamentTable Table, GameRoomManager.RoomEntry Room)>(tables.Length);
        Tournament? changed = null;
        if (!store.SystemUpdate(tournament.Id, current =>
        {
            if (current.CurrentRound is not { Status: "live" } latest || latest.Number != round.Number) return false;
            var tablesById = latest.Tables.ToDictionary(table => table.Id, StringComparer.Ordinal);
            var updated = false;
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var start in prepared)
            {
                if (!tablesById.TryGetValue(start.Table.Id, out var table) || table.Status != "starting"
                    || table.RoomId != start.Table.RoomId) continue;
                if (start.Room is { } room)
                {
                    table.Status = "playing";
                    table.Reason = "";
                    if (room.TournamentOpeningPending)
                    {
                        if (table.Games.Count == 0) table.StartedAt = now;
                        notifications.Add((table, room));
                    }
                    else table.StartedAt ??= new DateTimeOffset(room.CreatedAt).ToUnixTimeMilliseconds();
                }
                else
                {
                    table.Status = "blocked";
                    table.Reason = start.Failure ?? "本桌开局暂未完成，请重新落座。";
                    table.Seated0 = table.Seated1 = false;
                }
                updated = true;
            }
            changed = current;
            return updated;
        })) return;

        foreach (var (table, room) in notifications)
            PublishTournamentOpening(changed!, changed!.CurrentRound!, table, room, roster);
    }

    private static TournamentRoomStart? PrepareTournamentRoom(TournamentStore store, Tournament tournament, TournamentTable table,
        IReadOnlyDictionary<string, TournamentEntrant> roster, DateTimeOffset reconnectUntil)
    {
        if (table.RoomId is not { } roomId)
            return new(table, null, "缺少预分配的房间编号，请重新落座。");
        if (GameRoomManager.GetRoom(roomId) is { } existing) return new(table, existing, null);
        try
        {
            if (File.Exists(RoomJournal.PathOf(roomId))) throw new InvalidOperationException("对局恢复材料尚未处理，请裁判检查后重试。");
            var p0 = roster[table.Player0!];
            var p1 = roster[table.Player1!];
            var s0 = FindTournamentSession(p0.Account);
            var s1 = FindTournamentSession(p1.Account);
            if (s0 is null || s1 is null)
            {
                if (TournamentRuntime.CanWaitForTableReconnect(table, DateTimeOffset.UtcNow, reconnectUntil))
                    return null;
                throw new InvalidOperationException("双方需保持在线，请重新落座。");
            }
            if (s0.IsMatching || s1.IsMatching || s0.CurrentRoomCode is not null || s1.CurrentRoomCode is not null)
                throw new InvalidOperationException("请先退出普通匹配或好友房间，再重新落座。");
            var content = TournamentContent(tournament);
            var ruleset = content.Rules;
            var room = _qqAccessStore.ExecuteNewGameAdmission(new[] { p0.Account, p1.Account }, () =>
            {
                // 每桌累计断线宽限。先保存续局额度，进程重启后仍可按新房间号恢复。
                var grace = table.Games.LastOrDefault() is { } previous ? store.ReadDisconnectGrace(previous.RoomId) : null;
                if (grace is not null) store.SaveDisconnectGrace(roomId, grace[0], grace[1]);
                var created = GameRoomManager.CreateRoom(
                    s0.SessionId, p0.Account, p0.DeckRaw, s1.SessionId, p1.Account, p1.DeckRaw,
                    p0AlwaysPrompt: s0.AlwaysPromptOnLifeReveal, p1AlwaysPrompt: s1.AlwaysPromptOnLifeReveal,
                    p0CardBackId: s0.CardBackId, p1CardBackId: s1.CardBackId, p0SpriteMap: p0.Deck.SpriteMap, p1SpriteMap: p1.Deck.SpriteMap,
                    matchKind: MatchKind.Tournament, broadcastInitialState: false, p0DisplayName: p0.Name, p1DisplayName: p1.Name,
                    p0SpectateMode: SpectatingRules.Open, p1SpectateMode: SpectatingRules.Open,
                    openingReadinessMask: (s0.SupportsOpeningPreparation ? 1 : 0) | (s1.SupportsOpeningPreparation ? 2 : 0),
                    assignedRoomId: roomId, pinnedRuleset: ruleset, pinnedContentId: content.Id,
                    tournamentChooser: table.NextChooser);
                if (grace is not null) grace.CopyTo(created.DisconnectGraceRemainingMs, 0);
                // 若赛事落盘暂时失败，下一次可沿用房间并补发首个开局通知。
                created.TournamentOpeningPending = true;
                return created;
            });
            return new(table, room, null);
        }
        catch (Exception ex)
        {
            Log($"赛事第 {table.Number} 桌开局暂未完成：{ex.Message}");
            return new(table, GameRoomManager.GetRoom(roomId), ex.Message);
        }
    }

    private static void PublishTournamentOpening(Tournament tournament, TournamentRound round, TournamentTable table,
        GameRoomManager.RoomEntry room, IReadOnlyDictionary<string, TournamentEntrant> roster)
    {
        var p0 = roster[table.Player0!];
        var p1 = roster[table.Player1!];
        var sid0 = room.PlayerSessionIds[0];
        var sid1 = room.PlayerSessionIds[1];
        GameOpponent[sid0] = sid1;
        GameOpponent[sid1] = sid0;
        Send(sid0, new { proto = "MsgMatchFound", opponentName = p1.Name });
        Send(sid1, new { proto = "MsgMatchFound", opponentName = p0.Name });
        Send(sid0, new { proto = "MsgGameStart", MainDeck = p0.DeckRaw });
        Send(sid1, new { proto = "MsgGameStart", MainDeck = p1.DeckRaw });
        GameRoomManager.BroadcastInitialState(room);
        room.TournamentOpeningPending = false;
        try { SendTournamentClock(tournament, round, table); }
        catch (Exception ex) { LogErr($"赛事首次时钟推送暂未完成，稍后将重新同步：{ex.Message}"); }
    }

    internal static void SendTournamentClock(Tournament t, TournamentRound round, TournamentTable table)
    {
        var room = table.RoomId is null ? null : GameRoomManager.GetRoom(table.RoomId);
        var audience = SnapshotCurrentAccountSessions().Where(s => s.Account == table.Player0 || s.Account == table.Player1
            || room?.Spectators.ContainsKey(s.SessionId) == true).ToArray();
        if (audience.Length == 0) return;
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var key = table.RoomId ?? table.Id;
        var signature = string.Join(',', audience.Select(s => s.Account).OfType<string>()
            .Concat(t.Managers).Concat(t.Judges).Order(StringComparer.OrdinalIgnoreCase));
        if (!TournamentContactsByRoom.TryGetValue(key, out var cached) || cached.Signature != signature || cached.ExpiresAt <= now)
        {
            cached = new(signature, now + 10_000, ReadTournamentContacts(t, audience, table: table));
            TournamentContactsByRoom[key] = cached;
            if (TournamentContactsByRoom.Count > 512)
                foreach (var entry in TournamentContactsByRoom.Where(entry => entry.Value.ExpiresAt <= now)) TournamentContactsByRoom.TryRemove(entry.Key, out _);
        }
        foreach (var session in audience)
        {
            var moderator = GameChatRouting.CanModerate(t, session.Account, AdministratorPolicy.IsAuthorized(session.Account));
            var player = room?.PlayerSessionIds.Contains(session.SessionId, StringComparer.Ordinal) == true
                || string.Equals(session.Account, table.Player0, StringComparison.OrdinalIgnoreCase)
                || string.Equals(session.Account, table.Player1, StringComparison.OrdinalIgnoreCase);
            SendTournamentWire(session.SessionId, BuildTournamentClock(t, round, table, cached.Contacts, now,
                GameChatRouting.Channels(true, player, moderator)));
        }
    }

    private static Tournament? FindChatTournament(string? roomId)
        => roomId is null ? null : TournamentRuntime.Store?.FindByRoom(roomId);

    internal static JsonElement BuildTournamentClock(Tournament t, TournamentRound round, TournamentTable table,
        IReadOnlyList<TournamentContact> contacts, long now, string[]? chatChannels = null)
        => JsonSerializer.SerializeToElement(new { proto = "MsgTournamentClock", tournamentId = t.Id, t.Name, round = round.Number,
            round.Stage, isFinal = TournamentStore.IsFinal(round), table = table.Number, table.StartedAt,
            deadline = TournamentStore.TableDeadline(round, table), extraTurnLimit = (int?)null,
            t.BestOf, table.Wins0, table.Wins1, gameNumber = table.Games.Count + (table.Games.LastOrDefault()?.RoomId == table.RoomId ? 0 : 1),
            table.RoomId, contacts, chatChannels, manual = round.Status == "manual", serverNow = now }, TournamentStore.JsonOptions);
}
