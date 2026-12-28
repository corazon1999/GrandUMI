using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_004 : IScriptedEffect
{
    public string CardNumber => "EB06-004";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        int side = 1 - ctx.OwnerIndex;
        var targets = await EastBlueChoices.Pick(ctx, ctx.State.Players[side].Characters,
            c => ctx.State.OriginalPowerOf(side, c) <= 2000, "OppCharacter", "KO对方最多1张原本力量不高于2000的角色");
        if (targets.Count == 1) await AtomicOps.KOByEffectAsync(ctx.State, side, targets[0], ctx.Prompts, ctx.OwnerIndex);
    }
}

public sealed class EB06_011 : IScriptedEffect
{
    public string CardNumber => "EB06-011";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.EventMain or EffectTrigger.OnLifeRevealTrigger;

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        int owner = ctx.OwnerIndex, side = 1 - owner;
        if (ctx.Trigger == EffectTrigger.OnLifeRevealTrigger)
        {
            await AtomicOps.DrawAsync(state, owner, 2);
            if (!state.IsGameOver) await AtomicOps.OpponentDiscardChosen(state, ctx.Prompts, owner, 1);
            return;
        }
        if (!state.Players[owner].Leader.Info.HasKeyword("红发海盗团")) return;
        var field = state.Players[side].Characters;
        var weakened = await EastBlueChoices.Pick(ctx, field, _ => true, "OppCharacter",
            "本回合中，对方最多2张角色力量减少5000", 2);
        foreach (var card in weakened) AtomicOps.AddPowerThisTurn(card, -5000);

        // 可另选未减力的角色，送废不触发【KO时】。
        var targets = await EastBlueChoices.Pick(ctx, field, c => state.CurrentPowerOf(side, c) <= 2000,
            "OppCharacter", "将对方最多1张当前力量不高于2000的角色放入废弃区");
        if (targets.Count == 1)
            await AtomicOps.ProcessEffectLeavesAsync(state, side, targets, ctx.Prompts, "trash",
                (s, player, card) => AtomicOps.TrashFieldCard(s, player, card));
    }
}

public sealed class EB06_026 : IScriptedEffect
{
    public string CardNumber => "EB06-026";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        int owner = ctx.OwnerIndex;
        var state = ctx.State;
        var me = state.Players[owner];
        var cost = await EastBlueChoices.Pick(ctx, me.Characters,
            c => c.Info.HasKeyword("德莱斯罗兹") && state.OriginalPowerOf(owner, c) >= 8000,
            "OwnCharacter", "可以将1张原本力量至少8000的德莱斯罗兹角色放回手牌");
        if (cost.Count != 1) return;
        bool previous = EffectRuntime.PayingCost;
        EffectRuntime.PayingCost = true;
        try { AtomicOps.BounceToHand(state, owner, cost[0]); }
        finally { EffectRuntime.PayingCost = previous; }
        if (!me.Hand.Contains(cost[0])) return;
        var targets = await EastBlueChoices.Pick(ctx, me.Hand,
            c => c.Info.Kind == CardKind.Character && c.MatchesName("萨波") && state.HandPlayCost(owner, c) <= me.CostArea.Count,
            "OwnHand", $"登场手牌中最多1张费用不超过场上咚!!数（{me.CostArea.Count}）的萨波");
        if (targets.Count == 1) await AtomicOps.PlayFromHandFree(state, owner, targets[0]);
    }
}

public sealed class EB06_028 : EastBlueGuard
{
    public override string CardNumber => "EB06-028";
    protected override bool SelfOnly => true;
    protected override bool CoversOtherLeaves => true;
    protected override bool CanPayGuard(PlayerState player) => player.Hand.Count >= 2;
    protected override Task<bool> PayGuard(EffectContext ctx) => EastBlueChoices.Discard(ctx, 2, _ => true);

    protected override Task Enter(EffectContext ctx)
    {
        var id = ctx.Source.Id;
        ctx.State.ContinuousEffects.RemoveAll(e => e.SourceCardId == id.ToString());
        ctx.State.ContinuousEffects.Add(new ContinuousEffect
        {
            SourceCardId = id.ToString(),
            Scope = new ContinuousScope { Side = 0, IncludeCharacters = true, IncludeLeader = false },
            Predicate = (_, _, card) => card.Id == id,
            PowerDeltaResolver = (s, side, _) => s.Players[side].Trash.Count(c => c.Info.Kind == CardKind.Event) / 4 * 1000
        });
        return Task.CompletedTask;
    }
}

public sealed class EB06_035 : IScriptedEffect
{
    public string CardNumber => "EB06-035";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (!me.CostArea.Any(d => d.State == DonState.Attached && d.AttachedToCardId != null)) return;
        var targets = await EastBlueChoices.Pick(ctx, me.Hand, c => c.Info.Kind == CardKind.Character
            && c.Info.Power <= 7000 && !c.MatchesName("希尔巴兹·雷利") && c.Info.HasKeywordContaining("罗杰海盗团"),
            "OwnHand", "登场手牌中最多1张雷利以外、力量不高于7000且特征包含罗杰海盗团的角色");
        if (targets.Count == 1) await AtomicOps.PlayFromHandFree(ctx.State, ctx.OwnerIndex, targets[0]);
    }
}

public sealed class EB06_046 : IScriptedEffect
{
    public string CardNumber => "EB06-046";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO;

    public async Task Resolve(EffectContext ctx)
    {
        int owner = ctx.OwnerIndex, side = 1 - owner;
        if (ctx.Trigger == EffectTrigger.OnKO)
        {
            var laboon = await EastBlueChoices.Pick(ctx, ctx.State.Players[owner].Trash,
                c => c.Info.Kind == CardKind.Character && c.Info.Cost <= 5 && c.MatchesName("拉布"),
                "OwnTrashCharacter", "登场废弃区中最多1张费用不高于5的拉布");
            if (laboon.Count == 1) await AtomicOps.PlayFromTrashFree(ctx.State, owner, laboon[0]);
            return;
        }
        var targets = await EastBlueChoices.Pick(ctx, ctx.State.Players[side].Characters,
            c => ctx.State.CurrentCostOf(side, c) <= 2, "OppCharacter", "KO对方最多1张费用不高于2的角色");
        if (targets.Count == 1) await AtomicOps.KOByEffectAsync(ctx.State, side, targets[0], ctx.Prompts, owner);
    }
}

public sealed class EB06_051 : IScriptedEffect
{
    public string CardNumber => "EB06-051";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        int owner = ctx.OwnerIndex;
        var me = state.Players[owner];
        var id = ctx.Source.Id.ToString();
        state.ContinuousEffects.RemoveAll(e => e.SourceCardId == id);
        state.ContinuousEffects.Add(new ContinuousEffect
        {
            SourceCardId = id,
            Scope = new ContinuousScope { Side = 0, IncludeCharacters = true, IncludeLeader = false },
            OriginalPowerOverride = 6000,
            Predicate = (s, side, c) => side == owner && s.CurrentTurnPlayer != owner
                && c.Info.Power == 1000 && c.Info.HasKeyword("草帽一伙")
        });
        if (!me.Leader.MatchesName("蒙奇·D·路飞", state)) return;
        await AtomicOps.DrawAsync(state, owner, 1);
        if (!state.IsGameOver && me.Deck.Count > 0 && await ctx.Prompts.ConfirmOptional(owner, "将卡组顶的4张卡牌放入废弃区？"))
            AtomicOps.MillTop(me, 4);
    }
}

public sealed class EB06_056 : IScriptedEffect, ITriggeredEffectAvailability
{
    public string CardNumber => "EB06-056";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnAttackDeclare or EffectTrigger.OnLifeRevealTrigger;
    public bool IsTriggerAvailable(GameState state, int owner, CardInstance source, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload) => trigger == EffectTrigger.OnLifeRevealTrigger
        ? state.Players[owner].Leader.Info.HasKeyword("革命军") && state.Players[0].LifeCount + state.Players[1].LifeCount <= 5
        : trigger == EffectTrigger.OnAttackDeclare && state.Players[owner].LifeCount > 0 && !state.NoEffectLifeToHandThisTurn.Contains(owner);

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        int owner = ctx.OwnerIndex;
        if (!IsTriggerAvailable(state, owner, ctx.Source, ctx.Trigger, ctx.Vars)) return;
        if (ctx.Trigger == EffectTrigger.OnLifeRevealTrigger)
        {
            await AtomicOps.PlayFromTrashFree(state, owner, ctx.Source);
            return;
        }
        if (!await ctx.Prompts.ConfirmOptional(owner, "将最上方1张生命卡牌加入手牌，使对方最多1张角色力量减少3000？")
            || !IsTriggerAvailable(state, owner, ctx.Source, ctx.Trigger, ctx.Vars)) return;
        OfficialCoverageHelpers.LifeTopToHand(state, owner);
        var targets = await EastBlueChoices.Pick(ctx, state.Players[1 - owner].Characters, _ => true,
            "OppCharacter", "本回合中，对方最多1张角色力量减少3000");
        if (targets.Count == 1) AtomicOps.AddPowerThisTurn(targets[0], -3000);
    }
}
