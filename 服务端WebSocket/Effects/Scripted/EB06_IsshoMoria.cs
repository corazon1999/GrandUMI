using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

internal static class EB06FieldCost
{
    public static Task Register(EffectContext ctx, int delta, Func<GameState, int, CardInstance, bool> applies)
    {
        int owner = ctx.OwnerIndex;
        var id = ctx.Source.Id.ToString();
        ctx.State.ContinuousEffects.RemoveAll(e => e.SourceCardId == id);
        ctx.State.ContinuousEffects.Add(new ContinuousEffect
        {
            SourceCardId = id,
            Scope = new ContinuousScope { Side = 0, IncludeLeader = false, IncludeCharacters = true },
            CostDelta = delta,
            // 手牌费用也会查询持续修正，只对我方角色区内的实例生效。
            Predicate = (s, side, card) => side == owner && s.Players[owner].Characters.Contains(card)
                && applies(s, owner, card)
        });
        return Task.CompletedTask;
    }
}

public sealed class EB06_031 : IScriptedEffect, IFieldStaticEffect
{
    public string CardNumber => "EB06-031";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public Task RegisterFieldStatic(EffectContext ctx) => EB06FieldCost.Register(ctx, 3,
        (s, owner, card) => s.Players[owner].TotalDonInCostArea <= s.Players[1 - owner].TotalDonInCostArea
            && card.Info.HasKeyword("海军"));

    public async Task Resolve(EffectContext ctx)
    {
        if (!await AtomicOps.PromptReturnDonToDeck(ctx, 1)) return;
        int side = 1 - ctx.OwnerIndex;
        var targets = await EastBlueChoices.Pick(ctx, ctx.State.Players[side].Characters,
            c => c.IsTapped && ctx.State.CurrentCostOf(side, c) <= 9, "OppCharacter",
            "选择对方最多2张休息且费用不高于9的角色，下个重置阶段不转为活跃", 2);
        foreach (var target in targets) AtomicOps.PreventActivateNextReset(target);
    }
}

public sealed class EB06_043 : IScriptedEffect, IFieldStaticEffect, ITriggeredEffectAvailability
{
    private const string Crew = "恐怖之船海盗团";
    public string CardNumber => "EB06-043";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public Task RegisterFieldStatic(EffectContext ctx) => EB06FieldCost.Register(ctx, 4, (_, _, _) => true);

    public bool IsTriggerAvailable(GameState state, int owner, CardInstance source, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload) => HandlesTrigger(trigger)
            && state.Players[owner].Leader.Info.HasKeyword(Crew);

    public async Task Resolve(EffectContext ctx)
    {
        int owner = ctx.OwnerIndex;
        if (!ctx.State.Players[owner].Leader.Info.HasKeyword(Crew)) return;
        var trash = ctx.State.Players[owner].Trash;
        var selected = new List<CardInstance>();
        // 先确定整批目标，再登场，避免满场替换时新进废弃区的角色被再次选中。
        while (selected.Count < 3)
        {
            var pick = await EastBlueChoices.Pick(ctx, trash,
                c => c.Info.Kind == CardKind.Character && c.Info.Cost <= 4 && c.Info.HasKeyword(Crew)
                    && !selected.Any(other => other.MatchesName(c.Info.Name, ctx.State)
                        || c.MatchesName(other.Info.Name, ctx.State)),
                "OwnTrashCharacter", $"选择第{selected.Count + 1}张不同名且费用不高于4的《{Crew}》角色休息登场，或结束选择");
            if (pick.Count == 0) break;
            selected.Add(pick[0]);
        }
        foreach (var target in selected)
            await AtomicOps.PlayFromTrashFree(ctx.State, owner, target, restState: true, explicitPrompts: ctx.Prompts);
    }
}
