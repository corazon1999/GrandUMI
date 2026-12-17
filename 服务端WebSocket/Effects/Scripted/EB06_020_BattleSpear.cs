using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_020_BattleSpear : IScriptedEffect
{
    public string CardNumber => "EB06-020";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.EventMain;

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        var me = state.Players[ctx.OwnerIndex];
        if (me.RestDonCount > 0)
        {
            var krieg = await EastBlueChoices.Pick(ctx, me.Characters.Prepend(me.Leader),
                c => c.MatchesName("克里克", state), "OwnLeaderOrCharacter", "选择我方1张克里克，赋予最多3张休息咚!!");
            if (krieg.Count == 1)
                await AtomicOps.PromptChooseAndApplyDonCount(state, ctx.Prompts, ctx.OwnerIndex, 3,
                    "赋予克里克最多3张休息咚!!", d => d.State == DonState.Rest,
                    d => { d.State = DonState.Attached; d.AttachedToCardId = krieg[0].Id; });
        }

        int mode = await ctx.Prompts.ChooseOption(ctx.OwnerIndex, "大战枪：选择一项",
            ["KO最多1张休息状态且费用不高于4的角色", "费用不高于7的休息角色下个重置阶段无法转为活跃状态"]);
        if (mode is not (0 or 1)) return;
        int opponent = 1 - ctx.OwnerIndex;
        var picked = await EastBlueChoices.Pick(ctx, state.Players[opponent].Characters,
            c => c.IsTapped && state.CurrentCostOf(opponent, c) <= (mode == 0 ? 4 : 7),
            "OppCharacter", mode == 0 ? "选择最多1张角色KO" : "选择最多1张角色，使其下个重置阶段无法转为活跃状态");
        if (picked.Count == 0) return;
        if (mode == 0) await AtomicOps.KOByEffectAsync(state, opponent, picked[0], ctx.Prompts, ctx.OwnerIndex);
        else AtomicOps.PreventActivateNextReset(picked[0]);
    }
}
