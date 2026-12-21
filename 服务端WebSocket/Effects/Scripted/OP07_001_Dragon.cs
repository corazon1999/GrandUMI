using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

/// <summary>
/// OP07-001 蒙奇·D·龙（领袖 / 炎 / 5000 / 革命军）
/// 【启动主要】【每回合1次】赋予我方1张角色合计最多2张被赋予中的咚!!。
/// </summary>
public class OP07_001_Dragon : IScriptedEffect
{
    public string CardNumber => "OP07-001";

    public bool HandlesTrigger(EffectTrigger t) => t == EffectTrigger.ActivatedMain;

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];

        var key = "OP07-001-main" + ":" + ctx.Source.Id;
        if (me.TurnOnceUsed.Contains(key)) return;

        bool CanMove(DonCard don, CardInstance target)
            => don.State == DonState.Attached && don.AttachedToCardId is { } from && from != target.Id
                && (me.Leader.Id == from || me.Characters.Any(c => c.Id == from));
        var targets = await EastBlueChoices.Pick(ctx, me.Characters, c => me.CostArea.Any(d => CanMove(d, c)),
            "OwnCharacter", "选择1张己方角色，转移至多2张已赋予的咚!!给它");
        if (targets.Count != 1) return;
        var target = targets[0];
        var donors = me.CostArea.Where(d => CanMove(d, target)).ToList();
        var ids = await ctx.Prompts.ChooseCards(ctx.OwnerIndex, "OwnAttachedDon",
            "选择要转移的咚!!，可以从不同的卡上合计选择至多2张",
            donors.Select(d => d.Id.ToString()).ToList(), 0, Math.Min(2, donors.Count),
            new Dictionary<string, object?> { ["donChoices"] = AtomicOps.BuildDonPromptChoices(me, donors) });
        if (ids.Count is < 1 or > 2 || !me.Characters.Contains(target) || me.TurnOnceUsed.Contains(key)) return;
        var selected = donors.Where(d => ids.Contains(d.Id.ToString())).ToList();
        if (selected.Count != ids.Count || selected.Any(d => !me.CostArea.Contains(d) || !CanMove(d, target))) return;
        foreach (var don in selected) don.AttachedToCardId = target.Id;
        me.TurnOnceUsed.Add(key);
    }
}
