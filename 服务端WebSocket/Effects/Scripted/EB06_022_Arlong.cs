using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_022_Arlong : IScriptedEffect, IFieldStaticEffect
{
    public string CardNumber => "EB06-022";
    public bool HandlesTrigger(EffectTrigger t) => t == EffectTrigger.OnEnterField;

    public Task RegisterFieldStatic(EffectContext ctx)
    {
        int owner = ctx.OwnerIndex;
        var source = ctx.Source;
        string id = source.Id.ToString();
        ctx.State.ContinuousEffects.RemoveAll(e => e.SourceCardId == id);
        ctx.State.ContinuousEffects.Add(new ContinuousEffect
        {
            SourceCardId = id, Scope = new ContinuousScope { Side = 0, IncludeLeader = false },
            GrantKeyword = "速攻",
            Predicate = (s, side, card) => side == owner && card == source && s.Players[owner].Leader.Info.HasKeyword("鱼人族"),
        });
        return Task.CompletedTask;
    }
    public async Task Resolve(EffectContext ctx)
    {
        await AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 3);
        if (ctx.State.IsGameOver) return;
        var me = ctx.State.Players[ctx.OwnerIndex];
        var picked = await EastBlueChoices.Pick(ctx, me.Hand,
            c => c.Info.Kind == CardKind.Character && c.Info.Cost == 1 && c.Info.HasKeyword("鱼人族"),
            "OwnHand", "登场手牌中最多1张费用为1的鱼人族角色");
        if (picked.Count == 1) await AtomicOps.PlayFromHandFree(ctx.State, ctx.OwnerIndex, picked[0]);
    }
}
