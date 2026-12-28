using System.Diagnostics;

namespace GrandUMI.Game;

/// <summary>按服务端收到的消息和实际断开事件判定，不读取客户端提供的故障标记。</summary>
internal sealed class NetworkIncidentWindow
{
    private long _started = -1;
    private long _until;
    private long _cooldownUntil;
    internal bool Active => _started >= 0;

    // 时间单位为单调毫秒。允许短暂恢复抖动，但不能因反复断开无限续期。
    internal bool Update(long now, int seats, int accounts, int rooms)
    {
        if (Active && (now >= _started + 180_000 || now >= _until))
        {
            _started = -1;
            _cooldownUntil = now + 120_000;
        }
        if (now >= _cooldownUntil && accounts >= 6 && rooms >= 3 && accounts * 5 >= seats)
        {
            if (!Active) _started = now;
            _until = Math.Min(_started + 180_000, now + 45_000);
        }
        return Active;
    }
}

public static partial class GameRoomManager
{
    private static long _networkIncidents;
    internal static long NetworkIncidents => Interlocked.Read(ref _networkIncidents);
    internal static int ProtectedRoomCount => _rooms.Values.Count(r => r.Engine.State.NetworkProtectionActive);

    internal static async Task RunNetworkProtectionAsync(CancellationToken token)
    {
        var window = new NetworkIncidentWindow();
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));
        try
        {
            while (await timer.WaitForNextTickAsync(token))
            {
                try { CheckNetworkProtection(window); }
                catch (Exception ex) { Console.Error.WriteLine($"集中掉线采样失败：{ex.Message}"); }
            }
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
    }

    // 一次断开只在最初 30 秒参与触发。静默覆盖浏览器还没收到关闭帧的半开会话。
    internal static long LossAgeMs(RoomEntry room, int i, long now)
    {
        if (room.DisconnectedPlayers[i])
            return room.NetworkLossAt[i] > 0 ? ElapsedMilliseconds(room.NetworkLossAt[i], now) : long.MaxValue;
        long seen = WebSocketBridge.LastInbound(room.PlayerSessionIds[i]);
        if (seen <= 0) return -1;
        return Math.Max(-1, ElapsedMilliseconds(seen, now) - 12_000);
    }

    internal static void CheckNetworkProtection(NetworkIncidentWindow window)
    {
        var now = Stopwatch.GetTimestamp();
        var accounts = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var affected = new HashSet<RoomEntry>();
        var recent = new HashSet<RoomEntry>();
        var seats = 0;
        foreach (var room in _rooms.Values)
        {
            if (room.VsBot || room.IsRecoveryPaused || room.Engine.State.IsGameOver) continue;
            seats += 2;
            lock (room.ClockGate)
            {
                for (int i = 0; i < 2; i++)
                {
                    var age = LossAgeMs(room, i, now);
                    // 已受保护的房间持续失联时可维持本次保护，不能单靠很久以前断开的会话触发新事件。
                    if (age < 0 || (age > 30_000 && !(window.Active && room.Engine.State.NetworkProtectionActive))
                        || string.IsNullOrWhiteSpace(room.PlayerAccounts[i])) continue;
                    if (accounts.Add(room.PlayerAccounts[i])) recent.Add(room);
                }
                if (room.Engine.State.NetworkProtectionActive || recent.Contains(room)) affected.Add(room);
            }
        }

        var previous = window.Active;
        var active = window.Update(Environment.TickCount64, seats, accounts.Count, recent.Count);
        if (active != previous)
        {
            if (active) Interlocked.Increment(ref _networkIncidents);
            Console.WriteLine($"集中掉线保护{(active ? "启动" : "结束")} 异常账号={accounts.Count} 异常房间={recent.Count} 真人席位={seats}");
        }
        foreach (var room in affected)
        {
            var enabled = active && (recent.Contains(room) || room.Engine.State.NetworkProtectionActive);
            if (!enabled && !room.Engine.State.NetworkProtectionActive) continue;
            if (enabled && room.Engine.State.NetworkProtectionActive)
            {
                lock (room.ClockGate)
                    if (LossAgeMs(room, 0, now) >= 0 || LossAgeMs(room, 1, now) >= 0) continue;
                enabled = false;
            }
            // 与操作、终局排队；重领可能已在队列外完成，执行时再核实会话。
            EnqueueRecoveryWork(room, new RoomWork("NetworkProtection", Diagnostics.LatencyDiagnostics.Start(), () =>
            {
                lock (room.CleanupGate)
                {
                    if (!ReferenceEquals(GetRoom(room.RoomId), room) || room.Engine.State.IsGameOver
                        || room.IsRecoveryPaused || room.Engine.State.NetworkProtectionActive == enabled)
                        return Task.CompletedTask;
                    var at = Stopwatch.GetTimestamp();
                    if (enabled && LossAgeMs(room, 0, at) < 0 && LossAgeMs(room, 1, at) < 0)
                        return Task.CompletedTask;
                    SetNetworkProtection(room, enabled);
                }
                return Task.CompletedTask;
            }));
        }
    }

    // 调用方持有 CleanupGate。暂停时结清已用额度并撤销旧计时器，重启时只挂剩余时间。
    internal static void SetNetworkProtection(RoomEntry room, bool enabled)
    {
        var state = room.Engine.State;
        lock (room.ClockGate)
        {
            if (state.NetworkProtectionActive == enabled) return;
            var now = Stopwatch.GetTimestamp();
            state.NetworkProtectionActive = enabled;
            if (enabled)
            {
                ChargeOperationClockLocked(room, now);
                PauseInactivityTrackingLocked(room, now);
                StopOperationClockLocked(room);
                state.OperationClockPaused = state.OperationClockEnabled;
            }
            for (int i = 0; i < 2; i++)
            {
                if (!room.DisconnectedPlayers[i]) continue;
                var sid = room.PlayerSessionIds[i];
                if (enabled)
                {
                    if (_grace.TryRemove(room.RoomId + ":" + sid, out var timer))
                    {
                        timer.Cancel();
                        timer.Dispose();
                    }
                    room.DisconnectGraceRemainingMs[i] = Math.Max(0, room.DisconnectGraceRemainingMs[i]
                        - ElapsedMilliseconds(room.DisconnectStartedAt[i], now));
                    room.DisconnectStartedAt[i] = 0;
                }
                else
                {
                    room.DisconnectStartedAt[i] = now;
                    StartDisconnectGraceTimer(room, i, sid, room.DisconnectGraceRemainingMs[i]);
                }
            }
            if (!enabled && state.OperationClockEnabled)
                StartOperationClockLocked(room, DetermineOperationClockPlayer(room));
        }
        for (int i = 0; i < 2; i++)
            SendCurrentOpponentDisconnectState(room, i, room.PlayerSessionIds[i]);
        room.Engine.Broadcast("NetworkProtection", new { enabled });
    }
}
