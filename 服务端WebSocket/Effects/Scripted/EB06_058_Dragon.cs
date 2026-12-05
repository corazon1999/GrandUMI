using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_058_Dragon : IScriptedEffect
{
    public string CardNumber => "EB06-058";
    public bool HandlesTrigger(EffectTrigger t) => t == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        int owner = ctx.OwnerIndex;
        var me = ctx.State.Players[owner];
        if (!me.Leader.MatchesName("蒙奇·D·路飞") && !me.Leader.Info.HasKeyword("革命军")) return;
        await AtomicOps.PromptChooseAndApplyDonCount(ctx.State, ctx.Prompts, owner, 3,
            "赋予我方领袖最多3张休息状态的咚!!", d => d.State == DonState.Rest,
            d => { d.State = DonState.Attached; d.AttachedToCardId = me.Leader.Id; });
        var opponent = ctx.State.Players[1 - owner];
        if (opponent.LifeArea.FirstOrDefault() is not { } top ||
            !await ctx.Prompts.ConfirmOptional(owner, "将对方生命区最上方的1张牌放置到废弃区？")
            || opponent.LifeArea.FirstOrDefault() != top) return;
        opponent.LifeArea.RemoveAt(0);
        top.IsLifeFaceUp = false;
        opponent.Trash.Add(top);
    }
}
