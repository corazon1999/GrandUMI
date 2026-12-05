using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_055_Mihawk : IScriptedEffect
{
    public string CardNumber => "EB06-055";
    public bool HandlesTrigger(EffectTrigger t) => t is EffectTrigger.OnEnterField or EffectTrigger.OnLifeRevealTrigger;

    public async Task Resolve(EffectContext ctx)
    {
        int owner = ctx.OwnerIndex;
        if (ctx.Trigger == EffectTrigger.OnEnterField)
        {
            var hand = ctx.State.Players[owner].Hand;
            bool Eligible(CardInstance c) => !string.IsNullOrWhiteSpace(c.Info.Trigger);
            if (hand.Count(Eligible) < 3) return;
            var cards = await EastBlueChoices.Pick(ctx, hand, Eligible, "OwnHand",
                "可以公开3张具有触发的手牌，抽3张牌", 3);
            if (cards.Count != 3) return;
            ctx.BroadcastReveal(cards);
            await AtomicOps.DrawAsync(ctx.State, owner, 3);
            return;
        }
        int opponent = 1 - owner;
        bool Target(CardInstance card)
        {
            int cost = ctx.State.CurrentCostOf(opponent, card);
            return cost <= 5 || (cost <= 7 && card.HasProperty("斩"));
        }
        var target = await EastBlueChoices.Pick(ctx, ctx.State.Players[opponent].Characters, Target,
            "OppCharacter", "KO最多1张费用不高于7的斩属性角色，或费用不高于5的角色");
        if (target.Count == 1) await AtomicOps.KOByEffectAsync(ctx.State, opponent, target[0], ctx.Prompts, owner);
    }
}
