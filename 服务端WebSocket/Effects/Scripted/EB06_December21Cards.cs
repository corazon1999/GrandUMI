using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_002 : IScriptedEffect
{
    public string CardNumber => "EB06-002";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        if (state.Players[ctx.OwnerIndex].Characters.Contains(ctx.Source))
            AtomicOps.GiveKeyword(ctx.Source, "速攻", KeywordDuration.ThisTurn);
        var targets = await EastBlueChoices.Pick(ctx, state.Players[1 - ctx.OwnerIndex].Characters,
            c => c.IsTapped, "OppCharacter", "对方最多1张休息状态的角色本回合力量减少4000");
        if (targets.Count == 1) AtomicOps.AddPowerThisTurn(targets[0], -4000);
    }
}

public sealed class EB06_036 : IScriptedEffect
{
    public string CardNumber => "EB06-036";
    public bool HandlesTrigger(EffectTrigger trigger) =>
        trigger is EffectTrigger.OnEnterField or EffectTrigger.OnAttackDeclare;

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        var me = state.Players[ctx.OwnerIndex];
        var side = 1 - ctx.OwnerIndex;
        var opp = state.Players[side];
        if (ctx.Trigger == EffectTrigger.OnAttackDeclare)
        {
            var targets = await EastBlueChoices.Pick(ctx, opp.Characters,
                c => state.CurrentPowerOf(side, c) <= 6000, "OppCharacter",
                "本回合使对方最多1张当前力量不超过6000的角色效果无效");
            if (targets.Count == 1) AtomicOps.NullifyEffects(targets[0], KeywordDuration.ThisTurn);
            return;
        }

        if (!me.CostArea.Any(d => d.State == DonState.Attached && d.AttachedToCardId != null)) return;
        if (me.DonDeck.Count > 0 && await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex,
            "从咚!!卡组追加1张休息状态的咚!!？") && me.DonDeck.Count > 0)
            AtomicOps.RefreshDonFromDeck(me, 1, DonState.Rest);

        // 两个“最多1张”分别选择。移入手牌不构成伤害，不打开生命触发窗口。
        if (state.IsGameOver || opp.LifeArea.Count == 0 || state.NoEffectLifeToHandThisTurn.Contains(side)) return;
        var top = opp.LifeArea[0];
        if (await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex, "将对方最上面的1张生命卡牌加入对方手牌？")
            && opp.LifeArea.FirstOrDefault() == top && !state.NoEffectLifeToHandThisTurn.Contains(side))
            OfficialCoverageHelpers.LifeTopToHand(state, side);
    }
}

public sealed class EB06_044 : IScriptedEffect
{
    public string CardNumber => "EB06-044";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        if (await EastBlueChoices.Discard(ctx, 2, c => c.Info.HasKeyword("海军"))
            && ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeyword("海军"))
            await AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 4);
    }
}

public sealed class EB06_047 : IScriptedEffect
{
    public string CardNumber => "EB06-047";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.ActivatedMain;

    public async Task Resolve(EffectContext ctx)
    {
        if (!await October20CardHelpers.TrashSelf(ctx, "将此角色放入废弃区，尝试登场力量为1000的蒙奇·D·路飞？")) return;
        var targets = await EastBlueChoices.Pick(ctx, ctx.State.Players[ctx.OwnerIndex].Trash,
            c => c.Info.Kind == CardKind.Character && c.Info.Power == 1000 && c.MatchesName("蒙奇·D·路飞"),
            "OwnTrashCharacter", "登场废弃区中最多1张力量为1000的蒙奇·D·路飞");
        if (targets.Count == 1) await AtomicOps.PlayFromTrashFree(ctx.State, ctx.OwnerIndex, targets[0]);
    }
}

public sealed class EB06_053 : IScriptedEffect
{
    public string CardNumber => "EB06-053";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        if (!await EastBlueChoices.Discard(ctx, 1, _ => true)) return;
        var side = 1 - ctx.OwnerIndex;
        var opp = ctx.State.Players[side];
        var targets = await EastBlueChoices.Pick(ctx, opp.Characters,
            c => ctx.State.CurrentCostOf(side, c) <= opp.LifeCount,
            "OppCharacter", $"将对方最多1张费用不超过对方生命数（{opp.LifeCount}）的角色KO");
        if (targets.Count == 1) await AtomicOps.KOByEffectAsync(ctx.State, side, targets[0], ctx.Prompts, ctx.OwnerIndex);
    }
}
