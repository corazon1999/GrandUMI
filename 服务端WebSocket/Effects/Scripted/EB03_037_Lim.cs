namespace GrandUMI.Effects.Scripted;

/// <summary>
/// EB03-037 莉姆（角色 / 暗 / 时光旅诗，4 费 5000）
/// 【登场时】我方场上存在 7 张或更多咚!! 的场合，直到下个对方的结束阶段结束时为止，
///   我方所有拥有《时光旅诗》特征的领袖和角色力量 +1000。
///
/// </summary>
public class EB03_037_Lim : IScriptedEffect
{
    public string CardNumber => "EB03-037";

    public bool HandlesTrigger(EffectTrigger t) => t == EffectTrigger.OnEnterField;

    public Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (me.TotalDonInCostArea < 7) return Task.CompletedTask;
        // 登场结算时把限时修正记在受益卡上，莉姆离场或被无效不会撤销已结算的效果。
        foreach (var card in me.Characters.Prepend(me.Leader))
            if (card.Info.HasKeyword("时光旅诗"))
                AtomicOps.AddPowerUntilOppEnd(card, 1000, ctx.OwnerIndex);

        return Task.CompletedTask;
    }
}
