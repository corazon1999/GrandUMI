using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_034_Crocus : IScriptedEffect, IFieldStaticEffect
{
    public string CardNumber => "EB06-034";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public Task RegisterFieldStatic(EffectContext ctx)
    {
        int owner = ctx.OwnerIndex;
        var source = ctx.Source;
        var id = source.Id.ToString();
        ctx.State.ContinuousEffects.RemoveAll(e => e.SourceCardId == id);
        ctx.State.ContinuousEffects.Add(new ContinuousEffect
        {
            SourceCardId = id,
            Scope = new ContinuousScope { Side = 0, IncludeLeader = false, IncludeCharacters = true },
            GrantKeyword = "阻挡者",
            Predicate = (s, side, card) => side == owner && card == source
                && s.Players[owner].Leader.Info.HasKeywordContaining("罗杰海盗团"),
        });
        return Task.CompletedTask;
    }

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        bool CanAdd() => me.DonDeck.Count > 0 && me.CostArea.Any(d => d.State == DonState.Attached && d.AttachedToCardId != null);
        if (CanAdd() && await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex, "从咚!!卡组追加1张休息状态的咚!!？") && CanAdd())
            AtomicOps.RefreshDonFromDeck(me, 1, DonState.Rest);
    }
}
