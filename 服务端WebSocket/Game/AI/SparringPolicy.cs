using System.Text.Json;
using GrandUMI.Game.Actions;

namespace GrandUMI.Game.AI;

/// <summary>在基础模型的合法候选中选择。只读当前座位的可见信息，不接触对手手牌和未公开生命。</summary>
internal sealed class SparringPolicy(SyntheticBaselinePolicy baseline, bool expert) : IAiPolicy
{
    public string PolicyId => expert ? "grandumi.practice.expert.v1" : "grandumi.practice.hard.v1";
    public string ModelHash => baseline.ModelHash;

    public ValueTask<AiPolicySelection> SelectAsync(AiPolicyContext context, CancellationToken cancellationToken)
        => baseline.SelectWithAdjustment(context, cancellationToken, PolicyId, Adjust);

    internal double Adjust(JsonElement view, LegalActionCandidate candidate)
    {
        var self = view.GetProperty("self");
        var data = candidate.Data;
        var lives = self.GetProperty("life").GetArrayLength();
        switch (candidate.Action)
        {
            case "PlayCard":
            {
                var card = self.GetProperty("hand").GetProperty("cards")[data.GetProperty("handIndex").GetInt32()];
                // 优先使用能有效利用本回合资源的角色，专家额外保留高反击牌。
                var adjustment = Math.Clamp(card.GetProperty("effectiveCost").GetInt32(), 0, 10) * 9;
                if (expert && card.GetProperty("counter").GetInt32() >= 2000) adjustment -= 25;
                if (data.TryGetProperty("overflowTrashCardId", out _)) adjustment -= 350;
                return adjustment;
            }
            case "DeclareBlocker":
            case "PlayCounter":
            {
                var battle = view.GetProperty("battle");
                if (battle.ValueKind != JsonValueKind.Object) return 0;
                int? attack = VisiblePower(view, battle.GetProperty("attacker").GetString());
                string? target = battle.GetProperty("blocker").GetString() ?? battle.GetProperty("target").GetString();
                int? defend = VisiblePower(view, target);
                if (attack is null || defend is null) return 0;
                var gap = attack.Value + battle.GetProperty("attackerBonus").GetInt32()
                    - defend.Value - battle.GetProperty("defenderBonus").GetInt32();
                if (gap < 0) return 0;
                if (candidate.Action == "DeclareBlocker")
                    return lives <= 1 || gap >= 2000 || target != "self.leader" ? 550 : 0;
                if (!data.GetProperty("useCounterIcon").GetBoolean()) return 0;
                var hand = self.GetProperty("hand").GetProperty("cards");
                int value = hand[data.GetProperty("handIndex").GetInt32()].GetProperty("counter").GetInt32();
                if (value <= 0) return 0;
                if (value > gap) return 600 - value / 100;
                if (!expert) return 0;
                // 足够救下目标才组合反击，避免无效消耗。
                var total = hand.EnumerateArray().Sum(c => c.GetProperty("counter").GetInt32());
                return total > gap && (lives <= 1 || target != "self.leader") ? 510 + value / 100 : 0;
            }
            case "Attack" when expert:
                if (data.GetProperty("targetIsLeader").GetBoolean())
                    return view.GetProperty("opponent").GetProperty("life").GetArrayLength() == 0 ? 460 : 0;
                return 110;
            case "AttachDon" when expert:
                // 按两咚分配，面对零生命对手时先集中强化领航。
                if (view.GetProperty("opponent").GetProperty("life").GetArrayLength() == 0) return 440;
                return data.GetProperty("count").GetInt32() == 2 ? 55 : 0;
            default:
                return 0;
        }
    }

    private static int? VisiblePower(JsonElement view, string? reference)
    {
        if (reference is null) return null;
        var parts = reference.Split('.');
        if (parts.Length < 2 || !view.TryGetProperty(parts[0], out var player)) return null;
        if (parts[1] == "leader") return player.GetProperty("leader").GetProperty("currentPower").GetInt32();
        if (parts.Length != 3 || parts[1] != "character" || !int.TryParse(parts[2], out var index)) return null;
        var characters = player.GetProperty("characters");
        return index >= 0 && index < characters.GetArrayLength()
            ? characters[index].GetProperty("currentPower").GetInt32() : null;
    }
}
