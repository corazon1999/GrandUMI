using System.Threading.Channels;
using GrandUMI.Diagnostics;

namespace GrandUMI.Game.Tournaments;

public static class TournamentRuntime
{
    public static TournamentStore? Store { get; private set; }
    private const int MaxTableStartsPerBatch = 16;
    private static readonly TimeSpan TableReconnectGrace = TimeSpan.FromSeconds(10);
    private static readonly SemaphoreSlim RoomTransitions = new(1, 1);
    private static readonly SemaphoreSlim ParticipantWrites = new(1, 1);
    private static readonly Channel<bool> RoomStartSignals = Channel.CreateBounded<bool>(new BoundedChannelOptions(1)
    {
        SingleReader = true,
        FullMode = BoundedChannelFullMode.DropWrite,
    });
    public static void Initialize(TournamentStore store) => Store = store;

    public static async Task RunAsync(CancellationToken cancellationToken, Action? syncTitles = null)
    {
        try
        {
            await Task.WhenAll(RunMaintenanceAsync(cancellationToken, syncTitles), RunRoomStartsAsync(cancellationToken),
                WebSocketBridge.RunEventRemindersAsync(cancellationToken));
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
    }

    internal static void RequestRoomStarts() => RoomStartSignals.Writer.TryWrite(true);

    internal static bool CanWaitForTableReconnect(TournamentTable table, DateTimeOffset now, DateTimeOffset reconnectUntil)
        => now < reconnectUntil || (table.Games.LastOrDefault()?.CompletedAt ?? table.StartedAt)
            > (now - TableReconnectGrace).ToUnixTimeMilliseconds();

    // 给双方留出查看本局终局的时间。上局仍在持久化时不能提前占用同一账号。
    internal static bool CanStartNextGame(TournamentTable table, DateTimeOffset now)
        => table.Games.LastOrDefault() is not { } last
            || now.ToUnixTimeMilliseconds() >= last.CompletedAt + 4_000 && GameRoomManager.GetRoom(last.RoomId) is null;

    private static async Task RunRoomStartsAsync(CancellationToken cancellationToken)
    {
        var reconnectUntil = DateTimeOffset.UtcNow + TableReconnectGrace;
        await Task.Yield();
        // 启动时从持久状态恢复待开桌记录，后续由落座成功和巡检共用同一个唤醒信号。
        RequestRoomStarts();
        while (await RoomStartSignals.Reader.WaitToReadAsync(cancellationToken))
        {
            RoomStartSignals.Reader.TryRead(out _);
            try
            {
                while (await StartPendingBatchAsync(reconnectUntil, cancellationToken))
                    await Task.Yield();
            }
            catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
            {
                Console.Error.WriteLine($"[赛事] 待开桌处理未完成，下次巡检将继续：{ex.Message}");
            }
        }
    }

    internal static async Task<bool> StartPendingBatchAsync(DateTimeOffset reconnectUntil, CancellationToken cancellationToken)
    {
        if (Store is not { } store) return false;
        await RoomTransitions.WaitAsync(cancellationToken);
        var started = LatencyDiagnostics.Start();
        var budget = MaxTableStartsPerBatch;
        var pending = 0;
        var ready = 0;
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            var now = DateTimeOffset.UtcNow;
            foreach (var tournament in store.ReadOpen())
            {
                if (tournament.CurrentRound is not { Status: "live" } round) continue;
                var pendingTables = round.Tables.Where(table => table.Status == "starting").ToArray();
                pending += pendingTables.Length;
                // 启动初期和双方刚落座时暂留等待重连的桌，其他桌可以继续建房。
                var starts = pendingTables.Where(table => CanStartNextGame(table, now)
                    && (!CanWaitForTableReconnect(table, now, reconnectUntil) || WebSocketBridge.CanResumeTournamentTable(table))).ToArray();
                ready += starts.Length;
                var count = Math.Min(budget, starts.Length);
                if (count == 0) continue;
                WebSocketBridge.StartTournamentTables(store, tournament, round, starts.AsSpan(0, count), reconnectUntil);
                budget -= count;
            }
            var processed = MaxTableStartsPerBatch - budget;
            LatencyDiagnostics.RecordMetric("赛事待建房桌数", pending - processed, "桌");
            return ready > processed;
        }
        finally
        {
            RoomTransitions.Release();
            if (budget < MaxTableStartsPerBatch) LatencyDiagnostics.Observe("赛事建房批次", started);
        }
    }

    private static async Task RunMaintenanceAsync(CancellationToken cancellationToken, Action? syncTitles)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (await timer.WaitForNextTickAsync(cancellationToken))
        {
            try { await SynchronizeAsync(); syncTitles?.Invoke(); }
            catch (Exception ex) { Console.Error.WriteLine($"[赛事] 状态同步暂未完成，将重试：{ex.Message}"); }
        }
    }

    public static async Task SynchronizeAsync()
    {
        if (Store is not { } store) return;
        await RoomTransitions.WaitAsync();
        var started = LatencyDiagnostics.Start();
        try
        {
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var open = store.ReadOpen();
            if (open.Any(t => t.CurrentRound is { Status: "live" } round && round.Tables.Any(table => table.Status == "starting")))
                RequestRoomStarts();
            var knownRoomIds = open.SelectMany(t => t.Rounds).SelectMany(round => round.Tables)
                .Select(table => table.RoomId).OfType<string>().ToHashSet(StringComparer.Ordinal);
            // 终局已落库但房间仍在收尾时，重启后的同步也须兑现人工裁定。
            var closing = GameRoomManager.GetTournamentRoomIds().Where(id => !knownRoomIds.Contains(id))
                .Select(store.FindByRoom).OfType<Tournament>().DistinctBy(t => t.Id);
            foreach (var tournament in open.Concat(closing))
            {
                if (tournament.Status == "approved")
                {
                    if (now >= tournament.StartsAt - 300_000)
                        store.SystemUpdate(tournament.Id, t => TournamentStore.ReconcileCheckins(t, now));
                    WebSocketBridge.ProcessScheduledStart(store, tournament, now);
                    continue;
                }

                if (tournament.CurrentRound is { Status: "live" } round)
                {
                    var due = round.Tables.Where(table => TournamentStore.NeedsTimeNotice(round, table, now)).ToArray();
                    var missing = round.Tables.Where(table => table.Status == "playing" && table.RoomId is { } id && GameRoomManager.GetRoom(id) is null).ToArray();
                    if (due.Length > 0 || missing.Length > 0)
                    {
                        var notified = new List<TournamentTable>(due.Length);
                        store.SystemUpdate(tournament.Id, current =>
                        {
                            if (current.CurrentRound is not { Status: "live" } latest || latest.Number != round.Number) return false;
                            var changed = false;
                            foreach (var table in due)
                                if (TournamentStore.MarkTableOverdue(current, table.Id, now))
                                    notified.Add(latest.Tables.First(entry => entry.Id == table.Id));
                            foreach (var table in missing)
                            {
                                var entry = latest.Tables.First(item => item.Id == table.Id);
                                if (entry.Status != "playing" || entry.Confirmed || GameRoomManager.GetRoom(entry.RoomId!) is not null) continue;
                                entry.Status = "blocked"; entry.Seated0 = entry.Seated1 = false;
                                entry.Reason = "对局未能恢复，请裁判核查恢复日志后裁定，或确认可重赛后重新落座。";
                                changed = true;
                            }
                            return changed || notified.Count > 0;
                        });
                        foreach (var table in notified)
                            WebSocketBridge.SendTournamentOverdueNotice(tournament, table);
                    }
                }
                await SynchronizeRoomsAsync(tournament, sendClocks: true);
            }
        }
        finally { RoomTransitions.Release(); LatencyDiagnostics.Observe("赛事后台同步", started); }
    }

    public static async Task<Tournament> ExecuteAsync(Func<Tournament> mutation, string action)
    {
        var participant = TournamentStore.IsParticipantWrite(action);
        var gate = participant ? ParticipantWrites : RoomTransitions;
        var queuedAt = LatencyDiagnostics.Start();
        await gate.WaitAsync();
        try
        {
            if (participant) LatencyDiagnostics.Observe("赛事玩家写入排队", queuedAt);
            var result = mutation();
            if (action is "endRound" or "adjudicate" or "removeEntrant" or "withdraw" or "settle" or "correct")
                await SynchronizeRoomsAsync(result, sendClocks: false);
            return result;
        }
        finally { gate.Release(); }
    }

    private static Task SynchronizeRoomsAsync(Tournament tournament, bool sendClocks)
        => Task.WhenAll(tournament.Rounds.SelectMany(round => round.Tables
            .Where(table => table.RoomId is not null && (sendClocks || round.Status == "manual" || table.Confirmed))
            .Select(table => SynchronizeRoomAsync(tournament, round, table, sendClocks))));

    private static async Task SynchronizeRoomAsync(Tournament tournament, TournamentRound round, TournamentTable table, bool sendClocks)
    {
        if (GameRoomManager.GetRoom(table.RoomId!) is not { } room) return;
        if (sendClocks) GameRoomManager.PersistTournamentDisconnectGrace(room, onlyWhileDisconnected: true);
        if (round.Status == "manual" || table.Confirmed)
            await GameRoomManager.ApplyTournamentDecisionAsync(room.RoomId,
                round.Status == "manual" ? "赛事管理员结束本轮，等待逐桌人工结算" : table.Reason,
                table.Confirmed ? table.Outcome == "p0" ? 0 : table.Outcome == "p1" ? 1 : null : null);
        if (sendClocks) WebSocketBridge.SendTournamentClock(tournament, round, table);
    }

    public static void RecordResult(string roomId, int? winner, string? reason, DateTime completedAt)
    {
        if (Store is null) return;
        RecordResult(Store, roomId, winner, reason, completedAt);
    }

    internal static void RecordResult(TournamentStore store, string roomId, int? winner, string? reason, DateTime completedAt)
    {
        var tournament = store.FindByRoom(roomId);
        if (tournament is null) return;
        TournamentTable? recorded = null;
        var committed = store.SystemUpdate(tournament.Id, t =>
        {
            // 事务内重查当前房间，忽略上局重试、人工裁定与主动结束后的迟到终局。
            if (t.CurrentRound is not { Status: "live" } round
                || round.Tables.FirstOrDefault(m => m.RoomId == roomId) is not { Confirmed: false, Player1: not null } table
                || table.Status == "manual" || table.Games.Any(game => game.RoomId == roomId)) return false;
            var at = new DateTimeOffset(completedAt).ToUnixTimeMilliseconds();
            var outcome = winner switch { 0 => "p0", 1 => "p1", _ => "draw" };
            table.Games.Add(new(roomId, outcome, reason ?? "对局结束", at));
            recorded = table;
            var winsRequired = t.BestOf == 3 ? 2 : 1;
            // 单局瑞士轮沿用平局双败。系列赛和淘汰赛的平局不计胜场，原桌重开。
            if (table.Wins0 < winsRequired && table.Wins1 < winsRequired && (t.BestOf == 3 || round.Stage == "cut"))
            {
                table.Status = "starting";
                table.RoomId = Guid.NewGuid().ToString("N")[..12];
                table.Reason = outcome == "draw" ? "本局平局，原桌重新投骰。" : "原桌续局，由上局败者选择先后手。";
                return true;
            }
            TournamentStore.Finish(table, outcome == "draw" ? "doubleLoss" : outcome, reason ?? "对局结束", "system", at);
            TournamentStore.RefreshRound(t); return true;
        });
        if (committed && recorded is not null && (tournament.BestOf == 3 || recorded.Games.Count > 1 || !recorded.Confirmed))
            WebSocketBridge.SendTournamentSeriesResult(recorded);
    }

}
