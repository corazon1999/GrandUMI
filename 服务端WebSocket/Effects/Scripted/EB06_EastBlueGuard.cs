using System.Text.Json;
using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

public abstract class EastBlueGuard : IScriptedEffect, ITriggeredEffectAvailability
{
    public abstract string CardNumber { get; }
    protected abstract bool CoversOtherLeaves { get; }
    protected virtual bool SelfOnly => false;
    protected abstract bool CanPayGuard(PlayerState player);
    protected abstract Task<bool> PayGuard(EffectContext ctx);
    protected abstract Task Enter(EffectContext ctx);

    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.PreKO
        || (!SelfOnly && trigger == EffectTrigger.OnAllyWillBeKOd)
        || (CoversOtherLeaves && trigger == EffectTrigger.OnAllyWillLeaveField);

    private static CardInstance? Victim(PlayerState player, CardInstance source, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload)
    {
        if (trigger == EffectTrigger.PreKO) return source;
        var id = payload?.GetValueOrDefault("victimId")?.ToString();
        return player.Characters.FirstOrDefault(card => card.Id.ToString() == id);
    }

    private static bool OpponentActs(GameState state, int owner, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload)
    {
        if (trigger is EffectTrigger.PreKO or EffectTrigger.OnAllyWillBeKOd)
            return state.KOReason == "effect" && state.KOActingSide == 1 - owner;
        return payload?.GetValueOrDefault("actingSide") switch {
            int side => side == 1 - owner,
            JsonElement { ValueKind: JsonValueKind.Number } side => side.TryGetInt32(out var value) && value == 1 - owner,
            _ => EffectRuntime.CurrentActingSide == 1 - owner,
        };
    }

    private static string Once(CardInstance source) => $"{source.Info.Number}:guard:{source.Id}";

    public bool IsTriggerAvailable(GameState state, int owner, CardInstance source, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload)
    {
        if (trigger == EffectTrigger.OnEnterField) return true;
        var player = state.Players[owner];
        return HandlesTrigger(trigger) && player.Characters.Contains(source) && !player.TurnOnceUsed.Contains(Once(source))
            && CanPayGuard(player) && OpponentActs(state, owner, trigger, payload)
            && Victim(player, source, trigger, payload) is { } victim && (!SelfOnly || victim == source);
    }

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger == EffectTrigger.OnEnterField) { await Enter(ctx); return; }
        if (!IsTriggerAvailable(ctx.State, ctx.OwnerIndex, ctx.Source, ctx.Trigger, ctx.Vars)) return;
        var me = ctx.State.Players[ctx.OwnerIndex];
        var victim = Victim(me, ctx.Source, ctx.Trigger, ctx.Vars)!;
        if (!await PayGuard(ctx) || !me.Characters.Contains(victim)) return;
        me.TurnOnceUsed.Add(Once(ctx.Source));
        if (CoversOtherLeaves)
            ctx.State.MarkPreventEffectLeaveBatch(ctx.OwnerIndex, victim.Id, card => !SelfOnly || card == victim,
                isKoReplacement: ctx.Trigger is EffectTrigger.PreKO or EffectTrigger.OnAllyWillBeKOd);
        else
        {
            ctx.State.MarkPreventKO(victim.Id);
            if (ctx.State.SimultaneousKOVictimIds is { } batch)
                foreach (var card in me.Characters.Where(card => batch.Contains(card.Id))) ctx.State.MarkPreventKO(card.Id);
        }
    }
}
