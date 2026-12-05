using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_045_Nami : IScriptedEffect
{
    public string CardNumber => "EB06-045";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        var state = ctx.State;
        var owner = ctx.OwnerIndex;
        var me = state.Players[owner];
        if (!me.Leader.Info.HasKeyword("草帽一伙")) return;
        int mode = await ctx.Prompts.ChooseOption(owner, "奈美【登场时】选择一项",
            ["从废弃区登场最多2张力量为1000的角色（奈美除外）", "从废弃区将最多3张费用不高于4的角色加入手牌"]);
        if (mode == 1)
        {
            var picked = await EastBlueChoices.Pick(ctx, me.Trash,
                c => c.Info.Kind == CardKind.Character && c.Info.Cost <= 4,
                "OwnTrash", "将最多3张角色加入手牌", 3);
            foreach (var card in picked) AtomicOps.TrashToHand(me, card);
            return;
        }
        if (mode != 0 || state.NoPlayCharacterThisTurn.Contains(owner)) return;
        bool Eligible(CardInstance c) => c.Info.Kind == CardKind.Character && c.Info.Power == 1000
            && !c.MatchesName("奈美") && !c.Info.Abilities.Contains("无法通过效果登场")
            && (!state.NoPlayCharacterOriginalCostGteThisTurn.TryGetValue(owner, out int threshold) || c.Info.Cost < threshold);
        var entering = await EastBlueChoices.Pick(ctx, me.Trash, Eligible, "OwnTrash", "同时登场最多2张角色", 2);
        int overflow = me.Characters.Count + entering.Count - 5;
        if (overflow > 0)
        {
            var victims = await EastBlueChoices.Pick(ctx, me.Characters, _ => true, "OverflowTrash",
                $"登场前请选择{overflow}张原有角色放置到废弃区", overflow, overflow);
            if (victims.Count != overflow) return;
            foreach (var victim in victims)
            {
                me.Characters.Remove(victim);
                me.Trash.Add(victim);
            }
        }
        foreach (var card in entering)
        {
            int index = state.PendingEnterFields.Count;
            await AtomicOps.PlayFromTrashFree(state, owner, card);
            if (entering.Count > 1 && state.PendingEnterFields.Count == index + 1 && state.PendingEnterFields[index].CardId == card.Id)
            {
                state.PendingEnterFields.RemoveAt(index);
                state.EnqueueEnterField(owner, card, "trash", simultaneousBatchId: ctx.ExecutionId);
            }
        }
    }
}
