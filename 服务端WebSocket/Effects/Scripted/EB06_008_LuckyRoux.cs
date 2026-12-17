using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_008_LuckyRoux : IScriptedEffect, ITriggeredEffectAvailability
{
    public string CardNumber => "EB06-008";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnOppAttackDeclare;

    public bool IsTriggerAvailable(GameState state, int owner, CardInstance source, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload)
        => HandlesTrigger(trigger) && state.Players[owner].Characters.Contains(source);

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        int owner = ctx.OwnerIndex, opponent = 1 - owner;
        if (!state.Players[owner].Characters.Contains(ctx.Source)
            || !await ctx.Prompts.ConfirmOptional(owner, "将幸运·鲁放置到废弃区，发动效果？")
            || !state.Players[owner].Characters.Contains(ctx.Source)) return;
        AtomicOps.TrashFieldCard(state, owner, ctx.Source, ignoreEffectLeaveGuard: true);
        var targets = await EastBlueChoices.Pick(ctx, state.Players[opponent].Characters,
            card => state.CurrentPowerOf(opponent, card) <= 6000, "OppCharacter",
            "将对方最多1张力量不高于6000的角色放置到废弃区");
        if (targets.Count == 1)
            await AtomicOps.ProcessEffectLeavesAsync(state, opponent, targets, ctx.Prompts, "trash",
                (s, side, card) => AtomicOps.TrashFieldCard(s, side, card));
    }
}
