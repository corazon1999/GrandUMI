using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_016_Kuro : IScriptedEffect, IActivatedMainAvailability
{
    public string CardNumber => "EB06-016";
    public bool HandlesTrigger(EffectTrigger t) => t is EffectTrigger.OnMyTurnEnd or EffectTrigger.ActivatedMain;
    private static string Once(CardInstance c) => $"{c.Info.Number}:main:{c.Id}";
    public string? GetActivatedMainUnavailableReason(GameState state, int owner, CardInstance source)
    {
        if (state.Players[owner].TurnOnceUsed.Contains(Once(source))) return "本回合已发动";
        var opponent = state.Players[1 - owner];
        return opponent.Characters.Count == 0 || opponent.RestDonCount == 0 ? "需要对方场上有角色及休息状态的咚!!" : null;
    }
    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (ctx.Trigger == EffectTrigger.OnMyTurnEnd)
        {
            var chosen = await EastBlueChoices.Pick(ctx, me.Characters, c => c.Info.HasKeyword("东海"),
                "OwnCharacter", "将最多1张东海角色转为活跃状态");
            if (chosen.Count == 1) AtomicOps.ActivateCard(chosen[0]);
            return;
        }
        var opp = ctx.State.Players[1 - ctx.OwnerIndex];
        if (GetActivatedMainUnavailableReason(ctx.State, ctx.OwnerIndex, ctx.Source) != null) return;
        var target = await EastBlueChoices.Pick(ctx, opp.Characters, _ => true, "OppCharacter",
            "选择1张对方角色，赋予其1张对方的休息咚!!作为成本，可取消发动");
        if (target.Count != 1 || !me.Characters.Contains(ctx.Source)
            || GetActivatedMainUnavailableReason(ctx.State, ctx.OwnerIndex, ctx.Source) != null
            || AtomicOps.AttachDonFromCost(opp, target[0].Id, 1, DonState.Rest) != 1) return;
        me.TurnOnceUsed.Add(Once(ctx.Source));
        await AtomicOps.PromptChooseAndApplyDonCount(ctx.State, ctx.Prompts, ctx.OwnerIndex, 1,
            "将我方最多1张休息咚!!转为活跃状态", d => d.State == DonState.Rest, d => d.State = DonState.Active);
    }
}
