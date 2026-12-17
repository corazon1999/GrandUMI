using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public sealed class EB06_013_Alvida : IScriptedEffect, ITriggeredEffectAvailability
{
    public string CardNumber => "EB06-013";
    public bool HandlesTrigger(EffectTrigger trigger)
        => trigger is EffectTrigger.OnAllyWillBeKOd or EffectTrigger.OnAllyWillLeaveField;

    private static bool Eligible(CardInstance card, CardInstance source)
        => card != source && card.Info.HasKeyword("东海");

    public bool IsTriggerAvailable(GameState state, int owner, CardInstance source, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload)
    {
        if (!HandlesTrigger(trigger) || source.IsTapped || !AtomicOps.CanRestCard(state, source)
            || !state.Players[owner].Characters.Contains(source)) return false;
        bool opponentEffect = trigger == EffectTrigger.OnAllyWillBeKOd
            ? state.KOReason == "effect" && state.KOActingSide == 1 - owner
            : payload?.GetValueOrDefault("actingSide") switch
            {
                int side => side == 1 - owner,
                System.Text.Json.JsonElement side when side.ValueKind == System.Text.Json.JsonValueKind.Number
                    => side.TryGetInt32(out int actor) && actor == 1 - owner,
                _ => EffectRuntime.CurrentActingSide == 1 - owner,
            };
        var id = payload?.GetValueOrDefault("victimId")?.ToString();
        return opponentEffect && state.Players[owner].Characters.Any(c => c.Id.ToString() == id && Eligible(c, source));
    }

    public async Task Resolve(EffectContext ctx)
    {
        bool Available() => IsTriggerAvailable(ctx.State, ctx.OwnerIndex, ctx.Source, ctx.Trigger, ctx.Vars);
        if (!Available() || !await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex, "休息爱比达，保护其他东海角色不离场？")
            || !Available() || !AtomicOps.RestCard(ctx.State, ctx.Source)) return;
        var victim = Guid.Parse(ctx.Vars["victimId"]!.ToString()!);
        ctx.State.MarkPreventEffectLeaveBatch(ctx.OwnerIndex, victim, c => Eligible(c, ctx.Source),
            isKoReplacement: ctx.Trigger == EffectTrigger.OnAllyWillBeKOd);
    }
}
