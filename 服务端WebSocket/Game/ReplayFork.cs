using System.Text.Json;
using GrandUMI.Cards;
using GrandUMI.Effects.Rules;
using GrandUMI.Persistence;

namespace GrandUMI.Game;

// 仅保留当时允许玩家看到的牌面和数量。既不序列化录像，也不把终局揭示带入练习。
internal sealed record ReplayFork(int Tick, int Turn, int First, string PhaseName, ReplayFork.Side Self,
    ReplayFork.Side Rival, ReplayFork.Combat? Battle)
{
    internal sealed record Unit(string Number, string Id, bool IsTapped, int TurnPlayed, int AttachedDon,
        int PowerCurrent, int Cost, bool CannotActivateNextReset, bool EffectsNullified, bool ActivatedUsedThisTurn);
    internal sealed record Stage(string Number, bool Tapped, bool ActivatedUsedThisTurn);
    internal sealed record Life(bool FaceUp, string? Number);
    internal sealed record Side(string LeaderNumber, string LeaderId, int LeaderPower, bool LeaderTapped,
        int LeaderAttachedDon, bool LeaderActivatedUsedThisTurn, Unit[] FieldCards, Stage[] Stages, string[] TrashNumbers,
        Life[] LifeFaceUp, int DeckCount, int HandCount, int CostActive, int CostRest, int DonDeckCount);
    internal sealed record Combat(string AttackerCardId, string? TargetCardId, bool TargetIsLeader,
        string? BlockerCardId, int AttackerBonus, int DefenderBonus);

    internal static (ReplayFork Position, string FirstDeck, string SecondDeck) Read(
        CloudReplayLoadResult source, int tick, CardRuleset rules, int seed)
    {
        var frames = source.Document.GetProperty("snapshots");
        if (source.SharedAccess || tick < 0 || frames.GetArrayLength() < 2 ||
            !frames[frames.GetArrayLength()-1].GetProperty("isGameOver").GetBoolean())
            throw new ArgumentException("请使用本人已结束的云录像");

        var frame = frames.EnumerateArray().Single(f => f.GetProperty("tick").GetInt32() == tick);
        var phase = frame.GetProperty("phase").GetString();
        var me = frame.GetProperty("currentTurn").GetBoolean();
        if (frame.GetProperty("viewerKind").GetString() != "player" ||
            frame.GetProperty("matchKind").GetString() is not ("Ranked" or "RankedWild" or "Casual" or
                "CasualStandard" or "CasualWild" or "Matchmaking" or "RoomCode" or "Friendly" or "NewCardExpansion" or "UnknownHuman" or "Bot")
            || frame.GetProperty("isGameOver").GetBoolean() || frame.GetProperty("turnCount").GetInt32() < 1
            || frame.GetProperty("openingStage").GetString() != "Playing"
            || frame.TryGetProperty("pendingPrompt", out var prompt) && prompt.ValueKind != JsonValueKind.Null
            || !(me && phase == "Main" || !me && phase is "Counter" or "Block"))
            throw new ArgumentException("请选择本人的主要、阻挡或反击决策帧");

        var my = frame.GetProperty("my");
        var other = frame.GetProperty("opponent");
        var left = my.Deserialize<Side>(JsonSerializerOptions.Web)!;
        var right = other.Deserialize<Side>(JsonSerializerOptions.Web)!;
        var hand = my.GetProperty("handCardNumbers").Deserialize<string[]>()!;
        if (hand.Length != left.HandCount) throw new ArgumentException("本人手牌不完整");
        var combat = frame.GetProperty("battle").Deserialize<Combat>(JsonSerializerOptions.Web);
        if (me != (combat is null)) throw new ArgumentException("战斗状态不完整");
        var position = new ReplayFork(tick,frame.GetProperty("turnCount").GetInt32(),
            frame.GetProperty("isFirstPlayer").GetBoolean() ? 0 : 1,phase!,left,right,combat);
        var rng = new Random(seed);
        return (position, Sample(left,hand), Sample(right,[]));

        // 固定区域次序。所有暗牌独立于原录像，按领航颜色抽样，公开过的卡优先进入候选池。
        string Sample(Side side, string[] knownHand)
        {
            var leader = rules.FindCard(side.LeaderNumber);
            if (leader?.Kind != CardKind.Leader || side.FieldCards.Length > 5 || side.Stages.Length > 2)
                throw new ArgumentException("牌面不受支持");
            var cards = side.FieldCards.Select(c => c.Number).Concat(side.Stages.Select(c => c.Number))
                .Concat(side.TrashNumbers).Concat(knownHand)
                .Concat(side.LifeFaceUp.Where(c => c.FaceUp).Select(c => c.Number!)).ToList();
            int total = side.DeckCount + side.HandCount + side.FieldCards.Length + side.Stages.Length +
                side.TrashNumbers.Length + side.LifeFaceUp.Length;
            if (total is < 1 or > 80 || cards.Count > total ||
                cards.Any(n => rules.FindCard(n) is not { Playability: CardPlayability.Playable }))
                throw new ArgumentException("录像中存在不可用卡牌");
            var pool = CardDatabase.SetCodes.SelectMany(CardDatabase.GetBySet)
                .Where(c => c.Kind is CardKind.Character or CardKind.Stage or CardKind.Event &&
                    c.Playability == CardPlayability.Playable && c.ColorList.Intersect(leader.ColorList).Any())
                .OrderBy(c => c.Number,StringComparer.Ordinal)
                .SelectMany(c => Enumerable.Repeat(c.Number,Math.Max(0,4-cards.Count(n => n == c.Number)))).ToArray();
            rng.Shuffle(pool);
            var unknown = pool.OrderByDescending(n => cards.Contains(n)).Take(total-cards.Count).ToArray();
            rng.Shuffle(unknown);
            return string.Join('\n',new[] {side.LeaderNumber}.Concat(cards).Concat(unknown));
        }
    }

    internal void Apply(GameState state)
    {
        state.OpeningStage = OpeningStage.Playing;
        state.TurnCount = Turn;
        state.FirstPlayer = First;
        state.CurrentTurnPlayer = Battle is null ? 0 : 1;
        state.Phase = PhaseName switch { "Main" => Phase.Main, "Counter" => Phase.BattleCounter, _ => Phase.BattleBlock };
        Dictionary<string,CardInstance> ids = new();
        Restore(0,Self);
        Restore(1,Rival);
        if (Battle is { } b)
        {
            state.CurrentBattle = new BattleContext {
                AttackerPlayerIndex = 1, DefenderPlayerIndex = 0, AttackerCardId = ids[b.AttackerCardId].Id,
                TargetIsLeader = b.TargetIsLeader, TargetCardId = b.TargetIsLeader ? null : ids[b.TargetCardId!].Id,
                BlockerDeclared = b.BlockerCardId != null,
                ReplacedByBlockerCardId = b.BlockerCardId == null ? null : ids[b.BlockerCardId].Id,
                AttackerBattleBonus = b.AttackerBonus, DefenderBattleBonus = b.DefenderBonus
            };
        }
        // 在双方全部入场、持续效果生效后补齐面板差值。历史临时修正按本回合处理。
        foreach (var (seat,side) in new[] {(0,Self),(1,Rival)})
        {
            void Adjust(CardInstance card, int power) => card.PowerModThisTurn += power-state.CurrentPowerOf(seat,card);
            Adjust(state.Players[seat].Leader,side.LeaderPower);
            foreach (var unit in side.FieldCards)
            {
                var card = ids[unit.Id];
                card.CostModThisTurn += unit.Cost-state.CurrentCostOf(seat,card);
                Adjust(card,unit.PowerCurrent);
            }
        }

        void Restore(int seat,Side side)
        {
            var p = state.Players[seat];
            var pool = new Queue<CardInstance>(p.Deck);
            p.Deck.Clear();
            p.HasReDraw = false;
            p.MulliganDone = true;
            void Don(int count,DonState kind,CardInstance? target = null)
            {
                for (var i=0; i<count; i++)
                {
                    var d = p.DonDeck[0];
                    p.DonDeck.RemoveAt(0);
                    d.State = kind;
                    d.AttachedToCardId = target?.Id;
                    p.CostArea.Add(d);
                }
            }
            void Used(CardInstance card,bool used)
            {
                if (!used) return;
                p.OncePerTurnEffectUsedCardIds.Add(card.Id);
                p.TurnOnceUsed.Add($"{card.Id}-Activated");
                p.TurnOnceUsed.Add($"{card.Info.Number}-act:{card.Id}");
            }
            ids.Add(side.LeaderId,p.Leader);
            p.Leader.IsTapped = side.LeaderTapped;
            Used(p.Leader,side.LeaderActivatedUsedThisTurn);
            Don(side.CostActive,DonState.Active);
            Don(side.CostRest,DonState.Rest);
            Don(side.LeaderAttachedDon,DonState.Attached,p.Leader);
            foreach (var c in side.FieldCards)
            {
                var instance = pool.Dequeue();
                instance.IsTapped = c.IsTapped;
                instance.TurnPlayed = c.TurnPlayed;
                instance.CannotActivateNextReset = c.CannotActivateNextReset;
                instance.IsEffectsNullified = c.EffectsNullified;
                Used(instance,c.ActivatedUsedThisTurn);
                ids.Add(c.Id,instance);
                p.Characters.Add(instance);
                Don(c.AttachedDon,DonState.Attached,instance);
            }
            foreach (var stage in side.Stages)
            {
                var instance = pool.Dequeue();
                instance.IsTapped = stage.Tapped;
                Used(instance,stage.ActivatedUsedThisTurn);
                if (p.StageCard == null) p.StageCard = instance;
                else p.ExtraStageCard = instance;
            }
            foreach (var _ in side.TrashNumbers) p.Trash.Add(pool.Dequeue());
            if (seat == 0)
                for (int i=0; i<side.HandCount; i++) p.Hand.Add(pool.Dequeue());
            var visible = new Queue<CardInstance>(side.LifeFaceUp.Where(l => l.FaceUp).Select(_ => pool.Dequeue()));
            if (seat == 1)
                for (int i=0; i<side.HandCount; i++) p.Hand.Add(pool.Dequeue());
            foreach (var life in side.LifeFaceUp)
            {
                var card = life.FaceUp ? visible.Dequeue() : pool.Dequeue();
                card.IsLifeFaceUp = life.FaceUp;
                p.LifeArea.Add(card);
            }
            p.Deck.AddRange(pool);
            if (p.Deck.Count != side.DeckCount || p.DonDeck.Count != side.DonDeckCount)
                throw new ArgumentException("牌区数量校验不通过");
        }
    }
}
