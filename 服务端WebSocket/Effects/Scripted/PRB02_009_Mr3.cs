using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

/// <summary>
/// PRB02-009 Mr.3（加尔迪诺）（角色，水）
/// 当此角色因对方的效果而转为休息状态时可以发动。将此角色放置到废弃区，可以抽取 2 张卡牌。【阻挡者】
///
/// 实现说明 / 简化点：
///   - 用反应式 watcher OnCharRested 触发（该 watcher 仅在效果横置 RestCard 时派发，已排除自身攻击宣言的横置）。
///   - 根据横置事件记录的效果发动方判定，包含我方回合对方生命触发的效果。
///   - 仅当被横置的是本卡自身时发动（restedCardId == 自身）。
///   - 确认后放置废弃区并抽 2，不触发 KO 事件。
///   - 【阻挡者】为纯关键词，由引擎处理，此处仅实现主动效果部分。
/// </summary>
public class PRB02_009_Mr3 : IScriptedEffect, ITriggeredEffectAvailability
{
    public string CardNumber => "PRB02-009";

    public bool HandlesTrigger(EffectTrigger t) => t == EffectTrigger.OnCharRested;

    public bool IsTriggerAvailable(GameState state, int owner, CardInstance source, EffectTrigger trigger,
        IReadOnlyDictionary<string, object?>? payload) =>
        trigger == EffectTrigger.OnCharRested && payload?.GetValueOrDefault("reason") is "effect"
        && payload.GetValueOrDefault("actingSide") is int side && side == 1 - owner
        && payload.GetValueOrDefault("restedCardId") as string == source.Id.ToString();

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (!me.Characters.Contains(ctx.Source)) return;
        bool use = await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex,
            "Mr.3：将此角色放置到废弃区并抽取 2 张卡牌？");
        if (!use) return;

        // 放置废弃区（不触发 KO 事件）+ 抽 2
        AtomicOps.TrashFieldCard(ctx.State, ctx.OwnerIndex, ctx.Source);
        if (!me.Trash.Contains(ctx.Source)) return;
        await AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 2);
    }
}
