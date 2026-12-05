using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_037_Smoker : EastBlueGuard
{
    public override string CardNumber => "EB06-037";
    protected override bool CoversOtherLeaves => false;
    protected override bool CanPayGuard(PlayerState player) => player.CostArea.Count != 0;
    protected override Task<bool> PayGuard(EffectContext ctx) => AtomicOps.PromptReturnDonToDeck(ctx, 1);

    protected override async Task Enter(EffectContext ctx)
    {
        if (!await EastBlueChoices.Discard(ctx, 1, c => c.Info.HasKeyword("海军"))) return;
        await AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 2);
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (!ctx.State.IsGameOver && me.DonDeck.Count > 0 &&
            await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex, "从咚!!卡组追加1张活跃状态的咚!!？"))
            AtomicOps.RefreshDonFromDeck(me, 1);
    }
}
