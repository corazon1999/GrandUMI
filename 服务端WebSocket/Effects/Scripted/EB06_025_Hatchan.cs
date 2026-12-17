using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_025_Hatchan : IScriptedEffect
{
    public string CardNumber => "EB06-025";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnKO or EffectTrigger.ActivatedMain;

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (ctx.Trigger == EffectTrigger.ActivatedMain)
        {
            if (!me.Characters.Contains(ctx.Source)
                || !await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex, "将小八放置到废弃区，抽2张并将2张手牌放回卡组底？")
                || !me.Characters.Contains(ctx.Source)) return;
            AtomicOps.TrashFieldCard(ctx.State, ctx.OwnerIndex, ctx.Source, ignoreEffectLeaveGuard: true);
        }
        await AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 2);
        if (ctx.State.IsGameOver || me.Hand.Count == 0) return;
        if (ctx.Trigger == EffectTrigger.OnKO)
        {
            var discard = await EastBlueChoices.Pick(ctx, me.Hand, _ => true, "OwnHandDiscard", "丢弃1张手牌", 1, 1);
            if (discard.Count == 1) AtomicOps.DiscardHand(me, discard[0]);
            return;
        }
        int count = Math.Min(2, me.Hand.Count);
        var choices = me.Hand.ToDictionary(c => c.Id.ToString());
        var answer = await ctx.Prompts.ChooseCards(ctx.OwnerIndex, "OwnHand",
            $"将{count}张手牌自选顺序放回卡组底（先选的牌在较上方）", choices.Keys.ToList(),
            count, count, ordered: true, new Dictionary<string, object?>
            {
                ["choiceCards"] = me.Hand.Select(c => new { id = c.Id.ToString(), number = c.Info.Number }).ToList(),
            });
        if (answer.Count != count || answer.Distinct().Count() != count
            || answer.Any(id => !choices.TryGetValue(id, out var card) || !me.Hand.Contains(card))) return;
        foreach (var id in answer) AtomicOps.ReturnHandToDeckBottom(me, choices[id]);
    }
}
