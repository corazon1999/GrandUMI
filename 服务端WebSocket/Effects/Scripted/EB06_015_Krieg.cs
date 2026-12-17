using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_015_Krieg : IScriptedEffect
{
    public string CardNumber => "EB06-015";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        if (!await EastBlueChoices.Discard(ctx, 1, c => c.Info.HasKeyword("东海"))) return;
        var state = ctx.State;
        await AtomicOps.DrawAsync(state, ctx.OwnerIndex, 2);
        if (state.IsGameOver) return;

        // 双方都能成为目标，只有目标的持有者提供休息咚。
        var targets = state.Players.Where(p => p.RestDonCount > 0)
            .SelectMany(p => p.Characters.Prepend(p.Leader));
        var picked = await EastBlueChoices.Pick(ctx, targets, _ => true, "LeaderOrCharacter",
            "选择最多1张领袖或角色，赋予其持有者的1张休息咚!!");
        if (picked.Count != 1) return;
        var target = picked[0];
        var holder = state.Players.FirstOrDefault(p => p.Leader == target || p.Characters.Contains(target));
        if (holder is not null) AtomicOps.AttachDonFromCost(holder, target.Id, 1, DonState.Rest);
    }
}
