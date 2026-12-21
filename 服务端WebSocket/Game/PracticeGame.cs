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
    CardRuleset ruleset,
    int? savedSeed = null,
    ReplayFork? fork = null)
{
    private readonly string _roomId = $"practice-{Guid.NewGuid():N}";
    private readonly int _seed = savedSeed ?? RandomNumberGenerator.GetInt32(int.MaxValue);
    private readonly CancellationTokenSource _closed = new();
    private readonly PracticeHistory _history = new();
    private GameEngine? _engine;
    private int _busy;
    private int _revision;
    private AI.PracticeCoach.Line[]? _lines;
    private int _analysisVersion;
    private sealed record Trial(int Parent,int Seat,string Title,string Changes);
    private readonly Dictionary<int,Trial> _trials = new();

    private static int[] Resources(GameState state, int seat)
    {
        var self = state.Players[seat];
        return [self.Hand.Count,self.ActiveDonCount,self.Characters.Count,self.LifeCount,state.Players[1-seat].LifeCount];
    }

    private static string Delta(int[] before, int[] after)
    {
        string[] names = ["手牌","活跃咚","角色","生命","对方生命"];
        var parts = names.Select((name,i) => before[i] == after[i] ? null : $"{name} {before[i]}→{after[i]}")
            .Where(x => x is not null).ToArray();
        return parts.Length == 0 ? "手牌、活跃咚、角色和生命数量未变" : string.Join(" · ",parts);
    }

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
        _engine = await BuildAsync(_history.Current);
        FocusSeat(_engine.State, followTurn: true);
        _history.Select(_history.Current, Seat, terminal: false);
    }

    // 仅在独立双控桌内生成私有存档。客户端不能上传动作、种子或对局快照。
    internal sealed record Archive(string Engine, string Rules, string First, string Second,
        int FirstSeat, int Seed, int Seat, MatchReplay.ActionEntry[] Path, string Position, ReplayFork? Fork = null);

    // 不保存快照对象。对双方所有卡区的次序、咚和关键回合状态做摘要，复现偏差时拒绝开桌。
    private static string PositionDigest(GameState state)
    {
        static object Describe(CardInstance card) => new {
            card.Id, card.Info.Number, card.IsTapped, card.PowerModThisTurn,
            card.PowerModThisBattle, card.PowerModPersistent
        };
        var position = new
        {
            state.TurnCount, state.CurrentTurnPlayer, state.Phase, state.OpeningStage, state.IsGameOver,
            prompt = state.PendingPrompt?.PlayerIndex,
            seats = state.Players.Select(p => new
            {
                leader = Describe(p.Leader), field = p.Characters.Select(Describe),
                stage = p.StageCards.Select(Describe), life = p.LifeArea.Select(Describe),
                deck = p.Deck.Select(Describe), hand = p.Hand.Select(Describe),
                trash = p.Trash.Select(Describe), p.CostArea, p.DonDeck
            })
        };
        return Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(position)));
    }
    internal Archive Save(int revision)
    {
        if (revision != _revision || _engine is null || _engine.State.IsGameOver)
            throw new ArgumentException("请回到可操作的练习步骤再保存");
        return new(typeof(GameEngine).Module.ModuleVersionId.ToString(), ruleset.ManifestHash,
            firstDeck, secondDeck, firstSeat, _seed, Seat, _history.Current.Path().ToArray(), PositionDigest(_engine.State), fork);
    }

    internal static PracticeGame FromArchive(Archive saved, CardRuleset rules)
    {
        if (saved.Engine != typeof(GameEngine).Module.ModuleVersionId.ToString()
            || saved.Rules != rules.ManifestHash || saved.Path.Length > PracticeHistory.MaxNodes)
            throw new ArgumentException("练习引擎或规则已变更，请重新建立存档");
        return new(saved.First, saved.Second, saved.FirstSeat, rules, saved.Seed, saved.Fork);
    }

    internal async Task RestoreAsync(Archive saved)
    {
        await StartAsync();
        var started = Environment.TickCount64;
        foreach (var entry in saved.Path)
        {
            _closed.Token.ThrowIfCancellationRequested();
            if (Environment.TickCount64 - started > 20000)
                throw new TimeoutException("续局重建超时");
            SelectSeat(entry.PlayerIndex);
            if (await ApplyAsync(_revision, entry.Action, entry.Data) is not null)
                throw new InvalidOperationException("练习路线重放失败");
        }
        if (_engine is null || PositionDigest(_engine.State) != saved.Position)
            throw new InvalidOperationException("恢复的练习局面校验失败");
        SelectSeat(saved.Seat);
    }

    internal void SelectSeat(int seat)
    {
        if (seat is not (0 or 1)) throw new ArgumentException("请选择一号位或二号位");
        Seat = seat;
    }

    internal async Task ControlAsync(int revision, string? operation, int value)
    {
        if (revision != _revision) throw new ArgumentException("练习牌桌已更新，请重新选择节点");
        switch (operation)
        {
            case "analyze":
                _lines = AI.PracticeCoach.Analyze(_engine!.State,Seat);
                _analysisVersion = _revision+1;
                break;
            case "tryLine":
                if (_analysisVersion != revision || _lines is null || value < 0 || value >= _lines.Length)
                    throw new ArgumentException("局面已更新，请重新分析");
                var move = _lines[value];
                int actor = Seat, parent = _history.Current.Id;
                var before = Resources(_engine!.State,actor);
                if (await ApplyAsync(revision,move.Action,move.Data) is { } error)
                    throw new ArgumentException(error);
                _trials[_history.Current.Id] = new(parent,actor,move.Title,Delta(before,Resources(_engine.State,actor)));
                break;
            case "seat": SelectSeat(value); break;
            case "rewind": await RewindAsync(value); break;
            case "switchNode": await SwitchAsync(_history.Lookup(value)); break;
            default: throw new ArgumentException("练习操作无效");
        }
    }

    internal Task RewindAsync(int step) => SwitchAsync(_history.Ancestor(step));

    private async Task SwitchAsync(PracticeHistory.Node target)
    {
        if (target == _history.Current) return;
        // 重放失败或取消时保留原引擎、当前节点和座位。
        var rebuilt = await BuildAsync(target);
        var previous = _engine;
        _engine = rebuilt;
        Seat = target.NextSeat;
        _history.Select(target, Seat, rebuilt.State.IsGameOver);
        CloseEngine(previous);
    }

    internal async Task<string?> ApplyAsync(int revision, string action, JsonElement data)
    {
        if (revision != _revision) return "牌桌已更新，请按当前练习步骤重新操作";
        if (action.StartsWith("Debug", StringComparison.Ordinal)) return "练习对局不支持调试指令";

        var engine = _engine ?? throw new InvalidOperationException("练习尚未开始");
        var error = _history.Prepare(engine.State, Seat, action, data, out var target);
        if (error != null) return error;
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
            _engine = await BuildAsync(_history.Current);
            CloseEngine(engine);
            throw;
        }
        FocusSeat(engine.State, followTurn: engine.State.TurnCount != previousTurn
            || (engine.State.Phase == Phase.Main && previousPhase != Phase.Main));
        _history.Select(target!, Seat, engine.State.IsGameOver);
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
        else if (state.Phase is Phase.BattleBlock or Phase.BattleCounter && state.CurrentBattle is { } battle)
            Seat = battle.DefenderPlayerIndex;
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
            ["step"] = _history.Current.Step,
            ["revision"] = _revision,
            ["tree"] = _history.Snapshot(),
            ["forkTick"] = fork?.Tick,
            ["trials"] = JsonSerializer.SerializeToNode(_trials
                .Where(pair => pair.Value.Parent == _history.Current.Id && pair.Value.Seat == Seat)
                .Select(pair => new { node=pair.Key, title=pair.Value.Title, changes=pair.Value.Changes })),
            ["analysis"] = _analysisVersion == _revision && _lines is not null
                ? JsonSerializer.SerializeToNode(_lines.Select(x => new { title = x.Title, reason = x.Reason })) : null,
        };
        return snapshot;
    }

    internal void Close()
    {
        _closed.Cancel();
        if (Volatile.Read(ref _busy) == 0) CloseEngine(_engine);
    }

    private async Task<GameEngine> BuildAsync(PracticeHistory.Node target)
    {
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(_closed.Token);
        budget.CancelAfter(TimeSpan.FromSeconds(20));
        var engine = new GameEngine(
            _roomId,
            ("practice-1", "一号位", firstDeck),
            ("practice-2", "二号位", secondDeck),
            firstSeat,
            _seed,
            deferOpeningSetupUntilFirstPlayerChosen: true,
            deferInitialSetupUntilStart: true,
            dealLifeAfterMulligan: true,
            ruleset: ruleset);
        try
        {
            engine.State.SuppressExternalProfileLookups = true;
            if (fork is null) engine.BeginOpeningSequence();
            else fork.Apply(engine.State);
            await engine.WaitSettledForReplayAsync(15_000, null, budget.Token);

            var step = 0;
            foreach (var entry in target.Path())
            {
                budget.Token.ThrowIfCancellationRequested();
                step++;
                var promptId = entry.Action == "PromptResponse" ? engine.State.PendingPrompt?.PromptId : null;
                if (!engine.HandleAction(entry.PlayerIndex, entry.Action, entry.Data))
                    throw new InvalidOperationException($"无法重建练习的第 {step} 步");
                await engine.WaitSettledForReplayAsync(15_000, promptId, budget.Token);
            }

            return engine;
        }
        catch (OperationCanceledException) when (!_closed.IsCancellationRequested && budget.IsCancellationRequested)
        {
            CloseEngine(engine);
            throw new TimeoutException("重建练习路线超时，已保留原局面");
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
