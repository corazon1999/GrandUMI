using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_012_Adio : IScriptedEffect
{
    public string CardNumber => "EB06-012";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        if (!state.Players[ctx.OwnerIndex].Leader.Info.HasKeyword("时光旅诗")) return;
        int side = 1 - ctx.OwnerIndex;
        var field = state.Players[side].Characters;
        var rest = await EastBlueChoices.Pick(ctx, field, c => !c.IsTapped && AtomicOps.CanRestCard(state, c),
            "OppCharacter", "将对方最多1张角色转为休息状态");
        if (rest.Count == 1) AtomicOps.RestCard(state, rest[0]);

        var ko = await EastBlueChoices.Pick(ctx, field, c => c.IsTapped && state.CurrentCostOf(side, c) <= 5,
            "OppCharacter", "将对方最多1张休息状态且费用不高于5的角色KO");
        if (ko.Count == 1) await AtomicOps.KOByEffectAsync(state, side, ko[0], ctx.Prompts, ctx.OwnerIndex);
        if (state.IsGameOver) return;
        var frozen = await EastBlueChoices.Pick(ctx, field, c => c.IsTapped, "OppCharacter",
            "对方最多1张休息状态的角色在下个重置阶段无法转为活跃状态");
        if (frozen.Count == 1) AtomicOps.PreventActivateNextReset(frozen[0]);
    }
}
