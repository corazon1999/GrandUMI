using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using GrandUMI.Effects.Rules;
using GrandUMI.Game.Snapshot;

namespace GrandUMI.Game;

/// <summary>独立的练习牌桌。记录步骤用于回溯，状态与公开对战完全隔离。</summary>
internal sealed class PracticeGame(
    string firstDeck,
    string secondDeck,
    int firstSeat,
    CardRuleset ruleset)
{
    private readonly string _roomId = $"practice-{Guid.NewGuid():N}";
    private readonly int _seed = RandomNumberGenerator.GetInt32(int.MaxValue);
    private readonly CancellationTokenSource _closed = new();
    private readonly List<MatchReplay.ActionEntry> _steps = [];
    private GameEngine? _engine;
    private int _busy;
    private int _revision;

    internal int Seat { get; private set; }

    internal bool TryRun(Func<Task> operation, Action<Exception> onError)
    {
        if (_closed.IsCancellationRequested || Interlocked.CompareExchange(ref _busy, 1, 0) != 0)
            return false;
        _ = RunAsync();
        return true;

        async Task RunAsync()
        {
            try
            {
                _closed.Token.ThrowIfCancellationRequested();
                await operation();
            }
            catch (OperationCanceledException) when (_closed.IsCancellationRequested) { }
            catch (Exception error)
            {
                if (!_closed.IsCancellationRequested) onError(error);
            }
            finally
            {
                Volatile.Write(ref _busy, 0);
                if (_closed.IsCancellationRequested) CloseEngine(_engine);
            }
        }
    }

    internal async Task StartAsync()
    {
        _engine = await BuildAsync(0);
        FocusSeat(_engine.State, followTurn: true);
    }

    internal void SelectSeat(int seat)
    {
        if (seat is not (0 or 1)) throw new ArgumentException("请选择一号位或二号位");
        Seat = seat;
    }

    internal async Task RewindAsync(int step)
    {
        if (step < 0 || step > _steps.Count) throw new ArgumentException("回溯步骤超出范围");
        if (step == _steps.Count) return;
        var previous = _engine;
        _engine = await BuildAsync(step);
        _steps.RemoveRange(step, _steps.Count - step);
        CloseEngine(previous);
        FocusSeat(_engine.State, followTurn: true);
    }

    internal async Task<string?> ApplyAsync(int revision, string action, JsonElement data)
    {
        if (revision != _revision) return "牌桌已更新，请按当前练习步骤重新操作";
        if (action.StartsWith("Debug", StringComparison.Ordinal)) return "练习对局不支持调试指令";

        var engine = _engine ?? throw new InvalidOperationException("练习尚未开始");
        var previousTurn = engine.State.TurnCount;
        var previousPhase = engine.State.Phase;
        var promptId = action == "PromptResponse" ? engine.State.PendingPrompt?.PromptId : null;
        var receipt = engine.HandleActionWithReceipt(Seat, action, data);
        if (!receipt.Accepted) return receipt.RejectionReason ?? "动作不合法";

        try
        {
            await engine.WaitSettledForReplayAsync(15_000, promptId, _closed.Token);
        }
        catch when (!_closed.IsCancellationRequested)
        {
            _engine = await BuildAsync(_steps.Count);
            CloseEngine(engine);
            throw;
        }
        _steps.Add(new MatchReplay.ActionEntry(Seat, action, data));
        FocusSeat(engine.State, followTurn: engine.State.TurnCount != previousTurn
            || (engine.State.Phase == Phase.Main && previousPhase != Phase.Main));
        return null;
    }

    private void FocusSeat(GameState state, bool followTurn)
    {
        if (state.PendingPrompt is { } prompt)
            Seat = prompt.PlayerIndex;
        else if (!state.StartingPlayerChosen && state.StartingPlayerChooser is 0 or 1)
            Seat = state.StartingPlayerChooser;
        else if (state.OpeningStage == OpeningStage.Mulligan && state.Players[Seat].MulliganDone)
            Seat = 1 - Seat;
        else if (followTurn && state.OpeningStage == OpeningStage.Playing && !state.IsGameOver)
            Seat = state.CurrentTurnPlayer;
    }

    internal JsonObject Snapshot(string? requestId = null)
    {
        var engine = _engine ?? throw new InvalidOperationException("练习尚未开始");
        // 练习没有超时自动操作，双方的每个选择都由当前玩家完成。
        engine.State.StartingPlayerChoiceDeadlineUtc = null;
        engine.State.MulliganDeadlineUtc = null;
        var snapshot = JsonSerializer.SerializeToNode(
            StateSnapshotBuilder.Build(engine.State, Seat, requestId: requestId))!.AsObject();
        snapshot["tick"] = ++_revision;
        snapshot["practice"] = new JsonObject
        {
            ["seat"] = Seat,
            ["step"] = _steps.Count,
            ["revision"] = _revision,
        };
        return snapshot;
    }

    internal void Close()
    {
        _closed.Cancel();
        if (Volatile.Read(ref _busy) == 0) CloseEngine(_engine);
    }

    private async Task<GameEngine> BuildAsync(int step)
    {
        var engine = new GameEngine(
            _roomId,
            ("practice-1", "一号位", firstDeck),
            ("practice-2", "二号位", secondDeck),
            firstSeat,
            _seed,
            deferOpeningSetupUntilFirstPlayerChosen: true,
            deferInitialSetupUntilStart: true,
            ruleset: ruleset);
        try
        {
            engine.State.SuppressExternalProfileLookups = true;
            engine.BeginOpeningSequence();
            await engine.WaitSettledForReplayAsync(15_000, null, _closed.Token);

            for (var index = 0; index < step; index++)
            {
                _closed.Token.ThrowIfCancellationRequested();
                var entry = _steps[index];
                var promptId = entry.Action == "PromptResponse" ? engine.State.PendingPrompt?.PromptId : null;
                if (!engine.HandleAction(entry.PlayerIndex, entry.Action, entry.Data))
                    throw new InvalidOperationException($"无法重建练习的第 {index + 1} 步");
                await engine.WaitSettledForReplayAsync(15_000, promptId, _closed.Token);
            }

            return engine;
        }
        catch
        {
            CloseEngine(engine);
            throw;
        }
    }

    private static void CloseEngine(GameEngine? engine)
    {
        if (engine is null) return;
        if (!engine.State.IsGameOver) engine.State.IsDraw = true;
        engine.Prompts.CancelForGameOver();
    }
}
