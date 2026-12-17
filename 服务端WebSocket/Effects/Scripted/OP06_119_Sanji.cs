using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

/// <summary>
/// OP06-119 山智（角色）
/// 【登场时】公开我方卡组最上方的 1 张卡牌，并将最多 1 张"山智"以外的费用不高于 9 的角色登场。
///   之后，将剩余的卡牌放回卡组最下方。
/// </summary>
public class OP06_119_Sanji : IScriptedEffect
{
    public string CardNumber => "OP06-119";

    public bool HandlesTrigger(EffectTrigger t) => t == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];

        if (me.Deck.Count == 0) return;
        var topCard = me.Deck[0];
        ctx.BroadcastReveal(topCard);

        // 从卡组直接登场，避免套用仅限制手牌的效果或在受限时误把公开牌加入手牌。
        bool CanPlay() => topCard.Info.Kind == CardKind.Character && topCard.Info.Cost <= 9
            && !topCard.MatchesName("山智", ctx.State)
            && !ctx.State.NoPlayCharacterThisTurn.Contains(ctx.OwnerIndex)
            && (!ctx.State.NoPlayCharacterOriginalCostGteThisTurn.TryGetValue(ctx.OwnerIndex, out int minimum)
                || topCard.Info.Cost < minimum);

        if (CanPlay())
        {
            var id = topCard.Id.ToString();
            var chosen = await ctx.Prompts.ChooseCards(ctx.OwnerIndex, "SanjiPlayTop",
                $"选择公开的【{topCard.Info.Name}】登场，不选择则放回卡组底", [id], 0, 1,
                new Dictionary<string, object?>
                {
                    ["choiceCards"] = new[] { new { id, number = topCard.Info.Number } },
                });
            if (me.Deck.FirstOrDefault() != topCard) return;
            if (chosen.Count == 1 && chosen[0] == id && CanPlay())
                await AtomicOps.PlayFromDeckFree(ctx.State, ctx.OwnerIndex, topCard);
        }
        if (me.Deck.FirstOrDefault() == topCard)
        {
            me.Deck.RemoveAt(0);
            me.Deck.Add(topCard);
        }
    }
}
