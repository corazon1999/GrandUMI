using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

internal static class StarterDeckEffects
{
    internal static async Task KnockOutByPower(EffectContext ctx, int limit, bool original)
    {
        int opponent = 1 - ctx.OwnerIndex;
        var target = await StarterPreviewEffects.ChooseFromZone(ctx, ctx.State.Players[opponent].Characters,
            card => (original ? ctx.State.OriginalPowerOf(opponent, card) : ctx.State.CurrentPowerOf(opponent, card)) <= limit,
            "OppCharacter", $"选择对方最多1张{(original ? "原本" : "当前")}力量不高于{limit}的角色KO");
        if (target is not null)
            await AtomicOps.KOByEffectAsync(ctx.State, opponent, target, ctx.Prompts, ctx.OwnerIndex);
    }

    internal static async Task DrawAndDiscard(EffectContext ctx)
    {
        await AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 1);
        if (!ctx.State.IsGameOver)
            await AtomicOps.OpponentDiscardChosen(ctx.State, ctx.Prompts, ctx.OwnerIndex, 1);
    }
}

public sealed class ST37_002_Usopp : IScriptedEffect
{
    public string CardNumber => "ST37-002";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnKO;
    public Task Resolve(EffectContext ctx) => StarterDeckEffects.KnockOutByPower(ctx, 2000, original: false);
}

public sealed class ST37_003_Sanji : IScriptedEffect
{
    public string CardNumber => "ST37-003";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;
    public Task Resolve(EffectContext ctx) => ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeyword("阿拉巴斯坦王国")
        ? StarterDeckEffects.KnockOutByPower(ctx, 4000, original: true) : Task.CompletedTask;
}

public abstract class StarterConditionalAbility : IScriptedEffect, IFieldStaticEffect
{
    public abstract string CardNumber { get; }
    protected virtual int PowerDelta => 0;
    protected virtual string? Keyword => null;
    protected abstract bool Applies(PlayerState player, CardInstance source);
    public bool HandlesTrigger(EffectTrigger trigger) => false;
    public Task Resolve(EffectContext ctx) => Task.CompletedTask;

    public Task RegisterFieldStatic(EffectContext ctx)
    {
        int owner = ctx.OwnerIndex;
        var source = ctx.Source;
        string id = source.Id.ToString();
        ctx.State.ContinuousEffects.RemoveAll(effect => effect.SourceCardId == id);
        ctx.State.ContinuousEffects.Add(new ContinuousEffect
        {
            SourceCardId = id,
            Scope = new ContinuousScope { Side = 0, IncludeLeader = false },
            PowerDelta = PowerDelta,
            GrantKeyword = Keyword,
            Predicate = (state, side, card) => side == owner && card == source && Applies(state.Players[side], source),
        });
        return Task.CompletedTask;
    }
}

public sealed class ST37_008_Zoro : StarterConditionalAbility
{
    public override string CardNumber => "ST37-008";
    protected override int PowerDelta => 1000;
    protected override bool Applies(PlayerState player, CardInstance source) => player.AttachedDonCount(source.Id) >= 1;
}

public sealed class ST37_009_Igaram : IScriptedEffect, ITriggeredEffectAvailability
{
    public string CardNumber => "ST37-009";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.PreKO
        or EffectTrigger.OnAllyWillBeKOd or EffectTrigger.OnAllyWillLeaveField;

    public bool IsTriggerAvailable(GameState state, int owner, CardInstance source, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload) =>
        state.Players[owner].Characters.Contains(source) && !state.IsLeaveGuarded(source, "effect")
        && October9CardHelpers.OpponentEffect(state, owner, trigger, payload)
        && October9CardHelpers.Victim(state, owner, source, trigger, payload)?.Info.HasKeyword("阿拉巴斯坦王国") == true;

    public async Task Resolve(EffectContext ctx)
    {
        bool Available() => IsTriggerAvailable(ctx.State, ctx.OwnerIndex, ctx.Source, ctx.Trigger, ctx.Vars);
        if (!Available() || !await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex, "将伊格拉姆放回卡组最下方，代替本次离场？")
            || !Available()) return;
        var victim = October9CardHelpers.Victim(ctx.State, ctx.OwnerIndex, ctx.Source, ctx.Trigger, ctx.Vars)!;
        AtomicOps.ReturnFieldToDeckBottom(ctx.State, ctx.OwnerIndex, ctx.Source);
        if (ctx.State.Players[ctx.OwnerIndex].Deck.Contains(ctx.Source))
            ctx.State.MarkPreventEffectLeaveBatch(ctx.OwnerIndex, victim.Id, card => card.Info.HasKeyword("阿拉巴斯坦王国"),
                isKoReplacement: ctx.Trigger is EffectTrigger.PreKO or EffectTrigger.OnAllyWillBeKOd);
    }
}

public sealed class ST37_010_Koza : IScriptedEffect
{
    public string CardNumber => "ST37-010";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO;
    public Task Resolve(EffectContext ctx) => ctx.Trigger == EffectTrigger.OnKO
        ? AtomicOps.OpponentDiscardChosen(ctx.State, ctx.Prompts, 1 - ctx.OwnerIndex, 1)
        : StarterDeckEffects.DrawAndDiscard(ctx);
}

public sealed class ST37_014_Eyelashes : StarterConditionalAbility
{
    public override string CardNumber => "ST37-014";
    protected override string Keyword => "阻挡者";
    protected override bool Applies(PlayerState player, CardInstance source) => StarterPreviewEffects.OnlyAlabasta(player);
}

public sealed class ST38_005_Doublefinger : IScriptedEffect
{
    public string CardNumber => "ST38-005";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO;
    public async Task Resolve(EffectContext ctx)
    {
        await October29Effects.Reorder(ctx, life: false);
        await StarterDeckEffects.DrawAndDiscard(ctx);
    }
}

public sealed class ST38_006_Valentine : IScriptedEffect
{
    public string CardNumber => "ST38-006";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnKO;
    public Task Resolve(EffectContext ctx) => ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeywordContaining("巴洛克工作室")
        ? AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 2) : Task.CompletedTask;
}

public sealed class ST38_007_MerryChristmas : IScriptedEffect
{
    public string CardNumber => "ST38-007";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnKO;
    public Task Resolve(EffectContext ctx) => ctx.State.Players[ctx.OwnerIndex].Hand.Count <= 4
        ? AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 1) : Task.CompletedTask;
}

public sealed class ST38_009_DazBones : StarterConditionalAbility
{
    public override string CardNumber => "ST38-009";
    protected override string Keyword => "速攻";
    protected override bool Applies(PlayerState player, CardInstance source) => player.Trash.Count >= 10;
}

public sealed class ST38_012_Mr4 : IScriptedEffect, IActivatedMainAvailability
{
    public string CardNumber => "ST38-012";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.ActivatedMain;
    private static bool Eligible(CardInstance card) => card.Info.HasKeywordContaining("巴洛克工作室");

    public string? GetActivatedMainUnavailableReason(GameState state, int owner, CardInstance source)
    {
        var player = state.Players[owner];
        if (player.TurnOnceUsed.Contains(October29Effects.Once(source))) return "本回合已发动过此效果";
        return player.Trash.Count(Eligible) < 2 ? "废弃区需要至少2张具有巴洛克工作室特征的卡牌" : null;
    }

    public async Task Resolve(EffectContext ctx)
    {
        var player = ctx.State.Players[ctx.OwnerIndex];
        bool Available() => player.Characters.Contains(ctx.Source)
            && GetActivatedMainUnavailableReason(ctx.State, ctx.OwnerIndex, ctx.Source) is null;
        if (!Available()) return;
        var order = await October29Effects.Pick(ctx, player.Trash.Where(Eligible),
            "选择2张巴洛克工作室卡牌放回卡组底，先选者在上方；可以取消发动", "OwnTrash", 0, 2);
        if (order.Count != 2 || !Available() || order.Any(card => !player.Trash.Contains(card) || !Eligible(card))) return;
        foreach (var card in order) AtomicOps.ReturnTrashToDeckBottom(player, card);
        player.TurnOnceUsed.Add(October29Effects.Once(ctx.Source));
        AtomicOps.AddPowerUntilOppEnd(ctx.Source, 2000, ctx.OwnerIndex);
    }
}
