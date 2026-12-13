using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

/// <summary>
/// P-100 马歇尔·D·提奇（角色 / 地 / 四皇・黑胡子海盗团，cost10 power12000）
/// 【攻击时】本回合中，对方所有的领袖和角色效果无效。
///
/// 实现说明：
///   - 结算时记住对方席位，来源离场不影响已生效的本回合无效。
/// </summary>
public class P_100_Teach : IScriptedEffect
{
    public string CardNumber => "P-100";

    public bool HandlesTrigger(EffectTrigger t) => t == EffectTrigger.OnAttackDeclare;

    public Task Resolve(EffectContext ctx)
    {
        var self = ctx.Source;
        var selfId = self.Id;
        int opponent = 1 - ctx.OwnerIndex;

        ctx.State.ContinuousEffects.RemoveAll(e => e.SourceCardId == selfId.ToString());
        ctx.State.ContinuousEffects.Add(new ContinuousEffect
        {
            SourceCardId = selfId.ToString(),
            SourceCardNumber = self.Info.Number,
            PersistsAfterSourceLeaves = true,
            ExpiresAfterTurnCount = ctx.State.TurnCount,
            ExpiresAtEndOfTurnForSide = ctx.State.CurrentTurnPlayer,
            Scope = new ContinuousScope { Side = -1, IncludeLeader = true, IncludeCharacters = true },
            NullifyEffect = true,
            Predicate = (_, sideIdx, _) => sideIdx == opponent,
        });

        return Task.CompletedTask;
    }
}
