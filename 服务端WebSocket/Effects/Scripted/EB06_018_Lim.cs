using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_018_Lim : IScriptedEffect, IActivatedMainAvailability
{
    public string CardNumber => "EB06-018";
    public bool HandlesTrigger(EffectTrigger trigger)
        => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO or EffectTrigger.ActivatedMain;
    private static string Once(CardInstance source) => $"EB06-018:main:{source.Id}";

    public string? GetActivatedMainUnavailableReason(GameState state, int owner, CardInstance source)
    {
        var me = state.Players[owner];
        if (me.TurnOnceUsed.Contains(Once(source))) return "本回合已发动";
        return me.Characters.Any(c => c != source && c.Info.Cost == 5 && c.MatchesName("莉姆", state))
            ? "我方场上有其他原本费用为5的莉姆" : null;
    }

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger != EffectTrigger.ActivatedMain)
        {
            await EB05UpdatedEffects.SearchTop(ctx, 5, c => c.Info.HasKeyword("时光旅诗"), 2,
                "公开最多2张拥有时光旅诗特征的卡牌并加入手牌", false);
            return;
        }
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (!me.Characters.Contains(ctx.Source)
            || GetActivatedMainUnavailableReason(ctx.State, ctx.OwnerIndex, ctx.Source) != null) return;
        me.TurnOnceUsed.Add(Once(ctx.Source));
        foreach (var don in me.CostArea.Where(d => d.State == DonState.Rest).Take(2))
            don.State = DonState.Active;
    }
}
