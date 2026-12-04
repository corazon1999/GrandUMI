using GrandUMI.Cards;
using GrandUMI.Game;

namespace GrandUMI.Effects.Scripted;

internal static class StarterPreviewEffects
{
    internal static bool OnlyAlabasta(PlayerState player)
        => player.Characters.All(card => card.Info.HasKeyword("阿拉巴斯坦王国"));

    internal static bool IsBaroqueCharacter(CardInstance card)
        => card.Info.Kind == CardKind.Character && card.Info.HasKeywordContaining("巴洛克工作室");

    internal static async Task<CardInstance?> ChooseFromZone(EffectContext ctx, IEnumerable<CardInstance> zone,
        Func<CardInstance, bool> eligible, string kind, string text)
    {
        var picked = await October9CardHelpers.Pick(ctx, ctx.OwnerIndex, kind, text, zone.Where(eligible));
        var card = picked.SingleOrDefault();
        return card is not null && zone.Contains(card) && eligible(card) ? card : null;
    }

    internal static async Task PlayFromHand(EffectContext ctx, Func<CardInstance, bool> eligible)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        var target = await ChooseFromZone(ctx, me.Hand, eligible, "OwnHand",
            "选择我方手牌中最多1张符合条件的角色登场");
        if (target is not null) await AtomicOps.PlayFromHandFree(ctx.State, ctx.OwnerIndex, target);
    }

    internal static async Task TrashOpponentCharacter(EffectContext ctx, int limit, bool originalPower)
    {
        int opponent = 1 - ctx.OwnerIndex;
        var characters = ctx.State.Players[opponent].Characters;
        bool Eligible(CardInstance card) => (originalPower
            ? ctx.State.OriginalPowerOf(opponent, card) : ctx.State.CurrentPowerOf(opponent, card)) <= limit;
        var target = await ChooseFromZone(ctx, characters, Eligible, "OppCharacter",
            $"将对方最多1张{(originalPower ? "原本" : "")}力量不高于{limit}的角色放置到废弃区");
        if (target is not null)
            await AtomicOps.ProcessEffectLeavesAsync(ctx.State, opponent, [target], ctx.Prompts, "trash",
                (state, side, card) => AtomicOps.TrashFieldCard(state, side, card));
    }

    internal static async Task<bool> PayRestDon(EffectContext ctx, bool allowZero)
    {
        var active = ctx.State.Players[ctx.OwnerIndex].CostArea;
        var choices = active.Where(don => don.State == DonState.Active).ToList();
        if (choices.Count == 0) return allowZero;
        var answer = await ctx.Prompts.ChooseCards(ctx.OwnerIndex, "OwnDonCost",
            allowZero ? "选择最多1张活跃咚!!转为休息状态" : "选择1张活跃咚!!转为休息状态，或取消发动",
            choices.Select(don => don.Id.ToString()).ToList(), 0, 1,
            new Dictionary<string, object?> { ["donChoices"] = AtomicOps.BuildDonPromptChoices(ctx.State.Players[ctx.OwnerIndex], choices) });
        if (answer.Count == 0) return allowZero;
        if (answer.Count != 1) return false;
        var don = choices.Find(card => card.Id.ToString() == answer[0]);
        if (don is null || !active.Contains(don) || don.State != DonState.Active) return false;
        don.State = DonState.Rest;
        return true;
    }
}

public sealed class EB06_001_Luffy : IScriptedEffect, IActivatedMainAvailability
{
    public string CardNumber => "EB06-001";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.ActivatedMain;

    public string? GetActivatedMainUnavailableReason(GameState state, int ownerIndex, CardInstance source)
        => state.Players[ownerIndex].ActiveDonCount > 0 ? null : "需要1张活跃咚!!发动路飞的效果";

    public async Task Resolve(EffectContext ctx)
    {
        if (!await StarterPreviewEffects.PayRestDon(ctx, allowZero: false)) return;
        var characters = ctx.State.Players[ctx.OwnerIndex].Characters;
        if (characters.Count != 5 || characters.Any(card =>
                !card.Info.HasKeyword("东海") || !card.Info.HasKeyword("草帽一伙"))) return;

        var names = new HashSet<string>(StringComparer.Ordinal);
        foreach (var card in characters)
        {
            var currentNames = card.Info.AlsoNames.Concat(card.NameAliases).Prepend(card.Info.Name)
                .Where(name => card.MatchesName(name, ctx.State)).Distinct(StringComparer.Ordinal);
            if (currentNames.Any(name => !names.Add(name))) return;
        }

        int opponent = 1 - ctx.OwnerIndex;
        // 在结算时读取对方领袖的当前力量，覆盖本次结算时在场角色的原本力量。
        int power = ctx.State.CurrentPowerOf(opponent, ctx.State.Players[opponent].Leader);
        foreach (var card in characters) card.OriginalPowerOverride = power;
    }
}

public sealed class ST37_005_Nami : IScriptedEffect
{
    public string CardNumber => "ST37-005";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.ActivatedMain;

    public async Task Resolve(EffectContext ctx)
    {
        if (!await October20CardHelpers.TrashSelf(ctx, "将奈美放置到废弃区，发动效果？")) return;
        if (ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeyword("阿拉巴斯坦王国"))
            await October29Effects.Buff(ctx, -2000, leader: false, opponent: true);
    }
}

public sealed class ST37_006_Ace : IScriptedEffect
{
    public string CardNumber => "ST37-006";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;
    public Task Resolve(EffectContext ctx) => October29Effects.Buff(ctx, -3000, leader: false, opponent: true);
}

public sealed class ST37_007_Luffy : IScriptedEffect, IActivatedMainAvailability
{
    public string CardNumber => "ST37-007";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.ActivatedMain;

    public string? GetActivatedMainUnavailableReason(GameState state, int ownerIndex, CardInstance source)
    {
        var me = state.Players[ownerIndex];
        if (me.TurnOnceUsed.Contains(October29Effects.Once(source))) return "路飞的效果本回合已发动";
        return me.Hand.Count == 0 ? "需要丢弃1张手牌作为成本" : null;
    }

    public async Task Resolve(EffectContext ctx)
    {
        bool Available() => ctx.State.Players[ctx.OwnerIndex].Characters.Contains(ctx.Source)
            && GetActivatedMainUnavailableReason(ctx.State, ctx.OwnerIndex, ctx.Source) is null;
        if (!Available() || !await October29Effects.DiscardCost(ctx, 1, stillValid: Available)) return;
        ctx.State.Players[ctx.OwnerIndex].TurnOnceUsed.Add(October29Effects.Once(ctx.Source));
        int opponent = 1 - ctx.OwnerIndex;
        var target = await StarterPreviewEffects.ChooseFromZone(ctx, ctx.State.Players[opponent].Characters,
            card => ctx.State.CurrentPowerOf(opponent, card) <= 10000, "OppCharacter",
            "选择对方最多1张力量不高于10000的角色，本回合中使其效果无效");
        if (target is not null) AtomicOps.NullifyEffects(target, KeywordDuration.ThisTurn);
    }
}

public sealed class ST37_013_Vivi : IScriptedEffect, IActivatedMainAvailability
{
    public string CardNumber => "ST37-013";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnKO or EffectTrigger.ActivatedMain;

    public string? GetActivatedMainUnavailableReason(GameState state, int ownerIndex, CardInstance source)
    {
        var me = state.Players[ownerIndex];
        if (me.TurnOnceUsed.Contains(October29Effects.Once(source))) return "薇薇的效果本回合已发动";
        return me.Hand.Count == 0 ? "需要丢弃1张手牌作为成本" : null;
    }

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger == EffectTrigger.OnKO)
        {
            await StarterPreviewEffects.PlayFromHand(ctx, card => card.Info.Kind == CardKind.Character && card.Info.Cost <= 5);
            return;
        }

        var me = ctx.State.Players[ctx.OwnerIndex];
        bool Available() => me.Characters.Contains(ctx.Source)
            && GetActivatedMainUnavailableReason(ctx.State, ctx.OwnerIndex, ctx.Source) is null;
        if (!Available() || !await October29Effects.DiscardCost(ctx, 1, stillValid: Available)) return;
        me.TurnOnceUsed.Add(October29Effects.Once(ctx.Source));
        if (me.CostArea.Any(don => don.State == DonState.Rest))
            await October29Effects.AttachRestDon(ctx);

        int opponent = 1 - ctx.OwnerIndex;
        if (ctx.State.Players[opponent].Hand.Count >= 5)
            await AtomicOps.OpponentDiscardChosen(ctx.State, ctx.Prompts, opponent, 1);
    }
}

public sealed class ST37_015_YouAreTheSmallFry : IScriptedEffect
{
    public string CardNumber => "ST37-015";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.EventCounter or EffectTrigger.OnLifeRevealTrigger;

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger == EffectTrigger.OnLifeRevealTrigger)
            await StarterPreviewEffects.TrashOpponentCharacter(ctx, 5000, originalPower: false);
        else if (StarterPreviewEffects.OnlyAlabasta(ctx.State.Players[ctx.OwnerIndex]))
            await October9CardHelpers.BuffBattle(ctx);
    }
}

public sealed class ST37_017_IllSurpassYou : IScriptedEffect
{
    public string CardNumber => "ST37-017";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.EventMain or EffectTrigger.OnLifeRevealTrigger;

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger == EffectTrigger.OnLifeRevealTrigger)
            await October29Effects.Buff(ctx, -3000, opponent: true);
        else if (StarterPreviewEffects.OnlyAlabasta(ctx.State.Players[ctx.OwnerIndex]))
            await StarterPreviewEffects.TrashOpponentCharacter(ctx, 10000, originalPower: true);
    }
}

public sealed class ST38_003_AllSunday : IScriptedEffect
{
    public string CardNumber => "ST38-003";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO;

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger == EffectTrigger.OnEnterField)
        {
            await AtomicOps.OpponentDiscardChosen(ctx.State, ctx.Prompts, 1 - ctx.OwnerIndex, 1);
            return;
        }
        // 早期中文卡表使用了同一角色名的 Ms. 写法。
        await StarterPreviewEffects.PlayFromHand(ctx, card => StarterPreviewEffects.IsBaroqueCharacter(card)
            && card.Info.Cost <= 5 && !card.MatchesName("Miss.全周日", ctx.State)
            && !card.MatchesName("Ms.全周日", ctx.State));
        await October29Effects.Buff(ctx, -2000, leader: false, opponent: true);
    }
}

public sealed class ST38_004_Goldenweek : IScriptedEffect
{
    public string CardNumber => "ST38-004";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO;
    public Task Resolve(EffectContext ctx) => October29Effects.Move(ctx, 2, "hand", anySide: true);
}

public sealed class ST38_008_Crocodile : IScriptedEffect
{
    public string CardNumber => "ST38-008";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO;

    public async Task Resolve(EffectContext ctx)
    {
        int mode = await ctx.Prompts.ChooseOption(ctx.OwnerIndex, "克洛克达尔：选择以下1项",
            ["从废弃区登场最多1张费用不高于5的巴洛克工作室角色", "KO对方最多1张费用不高于5的角色"]);
        if (mode == 0)
        {
            var target = await StarterPreviewEffects.ChooseFromZone(ctx, ctx.State.Players[ctx.OwnerIndex].Trash,
                card => StarterPreviewEffects.IsBaroqueCharacter(card) && card.Info.Cost <= 5, "OwnTrashCharacter",
                "选择我方废弃区中最多1张符合条件的角色登场");
            if (target is not null) await AtomicOps.PlayFromTrashFree(ctx.State, ctx.OwnerIndex, target);
        }
        else if (mode == 1)
        {
            await October29Effects.Move(ctx, 5, "ko");
        }
    }
}

public sealed class ST38_011_Mr3 : IScriptedEffect
{
    public string CardNumber => "ST38-011";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO;

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger == EffectTrigger.OnKO)
        {
            await October29Effects.Move(ctx, 2, "ko");
            return;
        }
        await AtomicOps.DrawAsync(ctx.State, ctx.OwnerIndex, 1);
        if (!ctx.State.IsGameOver) await AtomicOps.OpponentDiscardChosen(ctx.State, ctx.Prompts, ctx.OwnerIndex, 1);
    }
}

public sealed class ST38_015_DontGetCocky : IScriptedEffect
{
    public string CardNumber => "ST38-015";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.EventMain or EffectTrigger.EventCounter;

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger == EffectTrigger.EventCounter)
            AtomicOps.AddLeaderPowerThisBattle(ctx.State, ctx.OwnerIndex, 3000);
        else if (ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeywordContaining("巴洛克工作室"))
            await October29Effects.Move(ctx, 2, "deckBottom", anySide: true);
    }
}

public sealed class ST38_016_WhoDoYouThinkIAm : IScriptedEffect
{
    public string CardNumber => "ST38-016";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.EventMain or EffectTrigger.EventCounter;

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        if (ctx.Trigger == EffectTrigger.EventCounter)
        {
            if (me.Trash.Count >= 10) await October9CardHelpers.BuffBattle(ctx);
            return;
        }
        if (!await StarterPreviewEffects.PayRestDon(ctx, allowZero: true)) return;
        var target = await StarterPreviewEffects.ChooseFromZone(ctx, me.Trash,
            StarterPreviewEffects.IsBaroqueCharacter, "OwnTrashCharacter",
            "选择我方废弃区中最多1张巴洛克工作室角色加入手牌");
        if (target is not null) AtomicOps.TrashToHand(me, target);
    }
}

public sealed class EB06_007_Yasopp : IScriptedEffect
{
    public string CardNumber => "EB06-007";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeyword("红发海盗团"))
            await EB05UpdatedEffects.SearchTop(ctx, 5, card => card.Info.HasKeyword("红发海盗团"), 2,
                "公开最多2张红发海盗团卡牌并加入手牌", trashRemainder: false);
    }
}

public sealed class EB06_017_Makino : IScriptedEffect
{
    public string CardNumber => "EB06-017";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;
    public Task Resolve(EffectContext ctx) => October29Effects.Move(ctx, 3, "rest");
}

public sealed class EB06_024_Buggy : IScriptedEffect
{
    public string CardNumber => "EB06-024";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnDamageToLeader or EffectTrigger.OnKO;

    public async Task Resolve(EffectContext ctx)
    {
        if (ctx.Trigger == EffectTrigger.OnDamageToLeader &&
            (!ctx.Vars.TryGetValue("attackerId", out var attacker) || attacker as string != ctx.Source.Id.ToString()))
            return;
        int count = ctx.Trigger == EffectTrigger.OnKO ? 4 : 3;
        int side = await ctx.Prompts.ChooseOption(ctx.OwnerIndex, $"巴奇：可以将一方卡组最上方的{count}张卡牌放置到废弃区",
            ["我方卡组", "对方卡组", "不发动"]);
        if (side is 0 or 1)
            AtomicOps.MillTop(ctx.State.Players[side == 0 ? ctx.OwnerIndex : 1 - ctx.OwnerIndex], count);
    }
}

public sealed class ST37_012_ChakaPell : IScriptedEffect
{
    public string CardNumber => "ST37-012";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnOppAttackDeclare;

    public async Task Resolve(EffectContext ctx)
    {
        var me = ctx.State.Players[ctx.OwnerIndex];
        var battle = ctx.State.CurrentBattle;
        string once = October29Effects.Once(ctx.Source, "redirect");
        bool CanRedirect() => battle is not null && battle == ctx.State.CurrentBattle &&
            battle.DefenderPlayerIndex == ctx.OwnerIndex && me.Characters.Contains(ctx.Source);
        if (!CanRedirect() || me.TurnOnceUsed.Contains(once) ||
            !await October29Effects.DiscardCost(ctx, 1, stillValid: () => CanRedirect() && !me.TurnOnceUsed.Contains(once))) return;
        me.TurnOnceUsed.Add(once);
        if (me.Leader.Info.HasKeyword("阿拉巴斯坦王国") &&
            await ctx.Prompts.ConfirmOptional(ctx.OwnerIndex, "将攻击对象改为恰卡&佩鲁？") && CanRedirect())
        {
            battle!.TargetIsLeader = false;
            battle.TargetCardId = ctx.Source.Id;
        }
    }
}

public sealed class ST37_016_AlabastaEvent : IScriptedEffect
{
    public string CardNumber => "ST37-016";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.EventMain or EffectTrigger.EventCounter;

    public async Task Resolve(EffectContext ctx)
    {
        int opponent = 1 - ctx.OwnerIndex;
        if (ctx.Trigger == EffectTrigger.EventCounter)
            AtomicOps.AddLeaderPowerThisBattle(ctx.State, ctx.OwnerIndex, 3000);
        else if (ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeyword("阿拉巴斯坦王国"))
        {
            var target = await StarterPreviewEffects.ChooseFromZone(ctx, ctx.State.Players[opponent].Characters,
                card => ctx.State.OriginalPowerOf(opponent, card) <= 3000, "OppCharacter",
                "选择对方最多1张原本力量不高于3000的角色KO");
            if (target is not null)
                await AtomicOps.KOByEffectAsync(ctx.State, opponent, target, ctx.Prompts, ctx.OwnerIndex);
        }
    }
}

public sealed class ST38_010_BonKurei : IScriptedEffect
{
    public string CardNumber => "ST38-010";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnKO;
    public Task Resolve(EffectContext ctx) => StarterPreviewEffects.PlayFromHand(ctx,
        card => StarterPreviewEffects.IsBaroqueCharacter(card) && card.Info.Cost <= 5);
}

public sealed class ST38_013_Mr5 : IScriptedEffect
{
    public string CardNumber => "ST38-013";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.OnEnterField or EffectTrigger.OnKO;

    public async Task Resolve(EffectContext ctx)
    {
        int opponent = 1 - ctx.OwnerIndex;
        var other = ctx.State.Players[opponent];
        if (ctx.Trigger == EffectTrigger.OnKO)
        {
            if (other.Hand.Count >= 6)
                await AtomicOps.OpponentDiscardChosen(ctx.State, ctx.Prompts, opponent, 2);
        }
        else if (ctx.State.Players[ctx.OwnerIndex].Leader.Info.HasKeywordContaining("巴洛克工作室") &&
            other.Characters.Count(card => card.Info.Cost >= 4) >= 2)
            await October29Effects.Move(ctx, 5, "ko");
    }
}

public sealed class ST38_017_VenomEvent : IScriptedEffect
{
    public string CardNumber => "ST38-017";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger is EffectTrigger.EventMain or EffectTrigger.OnLifeRevealTrigger;

    public async Task Resolve(EffectContext ctx)
    {
        await October29Effects.Move(ctx, 5, "ko");
        if (ctx.State.IsGameOver) return;
        var target = await StarterPreviewEffects.ChooseFromZone(ctx, ctx.State.Players[ctx.OwnerIndex].Characters,
            StarterPreviewEffects.IsBaroqueCharacter, "OwnCharacter", "选择我方最多1张巴洛克工作室角色KO");
        if (target is not null)
            await AtomicOps.KOByEffectAsync(ctx.State, ctx.OwnerIndex, target, ctx.Prompts, ctx.OwnerIndex);
    }
}
