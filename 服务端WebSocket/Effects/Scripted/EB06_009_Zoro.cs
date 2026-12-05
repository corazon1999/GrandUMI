using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_009_Zoro : EastBlueGuard
{
    public override string CardNumber => "EB06-009";
    protected override bool CoversOtherLeaves => true;
    protected override bool CanPayGuard(PlayerState player) => player.Hand.Count >= 2;
    protected override Task<bool> PayGuard(EffectContext ctx) => EastBlueChoices.Discard(ctx, 2, _ => true);

    protected override async Task Enter(EffectContext ctx)
    {
        if (await EastBlueChoices.Discard(ctx, 2, c => c.Info.Kind == CardKind.Character && c.Info.Power <= 2000)
            && ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeyword("草帽一伙"))
            await AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 4);
    }
}
