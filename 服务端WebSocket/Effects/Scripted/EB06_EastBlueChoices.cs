using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

internal static class EastBlueChoices
{
    internal static async Task<List<CardInstance>> Pick(EffectContext ctx, IEnumerable<CardInstance> zone,
        Func<CardInstance, bool> filter, string kind, string prompt, int max = 1, int min = 0)
    {
        var candidates = zone.Where(filter).ToList();
        if (candidates.Count == 0 || candidates.Count < min) return [];
        var ids = candidates.ToDictionary(c => c.Id.ToString());
        var result = await ctx.Prompts.ChooseCards(ctx.OwnerIndex, kind, prompt, ids.Keys.ToList(),
            min, Math.Min(max, ids.Count), new Dictionary<string, object?> {
                ["choiceCards"] = candidates.Select(c => new { id = c.Id.ToString(), number = c.Info.Number }).ToList()
            });
        if (result.Count < min || result.Count > max || result.Distinct().Count() != result.Count
            || result.Any(id => !ids.TryGetValue(id, out var c) || !zone.Contains(c) || !filter(c))) return [];
        return result.Select(id => ids[id]).ToList();
    }

    internal static async Task<bool> Discard(EffectContext ctx, int count, Func<CardInstance, bool> eligible)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (me.Hand.Count(eligible) < count) return false;
        var picked = await Pick(ctx, me.Hand, eligible, "OwnHandDiscard",
            $"选择{count}张符合条件的手牌丢弃，或取消发动", count);
        if (picked.Count != count) return false;
        bool before = EffectRuntime.PayingCost;
        EffectRuntime.PayingCost = true;
        try { foreach (var card in picked) AtomicOps.DiscardHand(me, card); }
        finally { EffectRuntime.PayingCost = before; }
        return true;
    }
}
