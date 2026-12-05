using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class P_159_Luffy : IScriptedEffect
{
    public string CardNumber => "P-159";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnKO;

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (me.AttachedDonCount(me.Leader.Id) == 0) return;
        var picked = await EastBlueChoices.Pick(ctx, me.Hand, c => c.Info.Kind == CardKind.Character
            && c.Info.HasKeyword("草帽一伙") && c.Info.Power <= 6000, "PlayCharFromHand",
            "登场最多1张力量不高于6000的草帽一伙角色");
        if (picked.Count == 1) await AtomicOps.PlayFromHandFree(ctx.State, ctx.OwnerIndex, picked[0]);
    }
}
