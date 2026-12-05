using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class P_154_Luffy : IScriptedEffect
{
    public string CardNumber => "P-154";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        var active = me.CostArea.Where(d => d.State == DonState.Active && d.AttachedToCardId is null).ToList();
        if (active.Count < 3 || !await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex, "是否休息3张咚!!来发动路飞的登场效果？")) return;
        var ids = await ctx.Prompts.ChooseCards(ctx.OwnerIndex, "RestOwnDon", "选择3张活跃的咚!!作为成本",
            active.Select(d => d.Id.ToString()).ToList(), 3, 3, new Dictionary<string, object?> {
                ["donChoices"] = active.Select(d => new { id = d.Id.ToString(), state = d.State.ToString() }).ToList()
            });
        var selected = active.Where(d => ids.Contains(d.Id.ToString()) && me.CostArea.Contains(d)
            && d.State == DonState.Active && d.AttachedToCardId is null).ToList();
        if (ids.Count != 3 || selected.Count != 3) return;
        foreach (var don in selected) don.State = DonState.Rest;
        if (!me.Leader.MatchesName("波特夹斯·D·艾斯")) return;
        var picked = await EastBlueChoices.Pick(ctx, me.Hand, c => c.Info.Kind == CardKind.Character
            && c.MatchesName("波特夹斯·D·艾斯") && c.Info.Power <= 8000, "PlayCharFromHand",
            "登场最多1张力量不高于8000的波特夹斯·D·艾斯");
        if (picked.Count == 1) await AtomicOps.PlayFromHandFree(ctx.State, ctx.OwnerIndex, picked[0]);
    }
}
