using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_027_Lucy : IScriptedEffect
{
    public string CardNumber => "EB06-027";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        int owner = ctx.OwnerIndex;
        var me = state.Players[owner];
        bool CanActivate(CardInstance card) => card.Info.Kind == CardKind.Event
            && me.Leader.Info.HasKeyword("德莱斯罗兹") && card.Info.HasKeyword("德莱斯罗兹")
            && card.Info.EffectTags.Contains("EventMain") && state.HandPlayCost(owner, card) <= 4
            && Game.Hex.HexRules.CanActivateHandEventEffect(state, owner)
            && (Rules.CardRulesetManager.For(state).TryGetScriptedEffect(card.Info.Number) is not IEventMainAvailability cost
                || cost.GetEventMainUnavailableReason(state, owner, card, 0) == null);
        var events = await EastBlueChoices.Pick(ctx, me.Hand, CanActivate, "OwnHandEvent",
            "发动手牌中最多1张费用不高于4的德莱斯罗兹事件");
        if (events.Count != 1 || !me.Hand.Remove(events[0])) return;
        me.Trash.Add(events[0]);
        await EffectRuntime.ResolvePlayedEvent(state, owner, events[0], EffectTrigger.EventMain, ctx.Prompts);
        if (!state.IsGameOver)
            await EffectRuntime.TriggerEvent(state, EffectTrigger.OnOppEventPlayed, ctx.Prompts,
                new Dictionary<string, object?> { ["owner"] = owner });
    }
}
