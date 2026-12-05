using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class P_163_Mihawk : IScriptedEffect, IActivatedMainAvailability
{
    public string CardNumber => "P-163";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.ActivatedMain;
    private static string UseKey(CardInstance source) => $"P-163:main:{source.Id}";

    public string? GetActivatedMainUnavailableReason(GameState state, int owner, CardInstance source)
    {
        var me = state.Players[owner];
        if (me.TurnOnceUsed.Contains(UseKey(source))) return "本回合已发动";
        return AtomicOps.RestableCount(state, me) == 0 ? "需要1张可转为休息状态的卡牌" : null;
    }

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        int owner = ctx.OwnerIndex;
        var me = state.Players[owner];
        if (GetActivatedMainUnavailableReason(state, owner, ctx.Source) != null
            || !await AtomicOps.PromptRestOwnCards(ctx, 1, "可以休息我方1张卡牌，或取消发动", optional: true)) return;

        me.TurnOnceUsed.Add(UseKey(ctx.Source));
        if (!state.Players.Any(p => p.Characters.Any(c => state.CurrentCostOf(c) >= 5))) return;
        await AtomicOps.PromptChooseAndApplyDonCount(state, ctx.Prompts, owner, 3, "赋予米霍克最多3张休息状态的咚!!",
            don => don.State == DonState.Rest && don.AttachedToCardId is null,
            don => { don.State = DonState.Attached; don.AttachedToCardId = ctx.Source.Id; });
    }
}
