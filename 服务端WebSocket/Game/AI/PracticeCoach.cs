using System.Text.Json;
using GrandUMI.Game.Actions;
using GrandUMI.Training;

namespace GrandUMI.Game.AI;

// 排序使用陪练策略的观察和合法动作掩码。分值只用于当前决策内的排序，不换算成胜率。
internal static class PracticeCoach
{
    internal sealed record Line(string Action, JsonElement Data, string Title, string Reason);

    internal static Line[] Analyze(GameState state, int seat)
    {
        if (state.IsGameOver || state.OpeningStage != OpeningStage.Playing || state.PendingPrompt != null)
            throw new ArgumentException("请先完成开局或当前效果选择");
        var legal = LegalActionService.Enumerate(state,seat,LegalActionPurpose.Inference);
        if (legal.IsEmpty) throw new ArgumentException("请切换到当前可行动的座位");
        var view = TrainingObservationBuilder.Build(state,seat);
        var options = new List<(double Score,Line Move)>();
        var self = state.Players[seat];
        var opponent = state.Players[1-seat];
        CardInstance Lookup(PlayerState player,string id) =>
            player.Characters.Concat(player.StageCards).Append(player.Leader).First(c => c.Id.ToString() == id);
        static string Name(CardInstance card) => $"{card.Info.Name}（{card.Info.Number}）";
        for (int i=0; i<legal.Candidates.Count; i++)
        {
            if (legal.Mask.Bits[i] != 1) continue;
            var c = legal.Candidates[i];
            var choices = SyntheticBaselinePolicy.MaterializePromptChoices(view,c);
            if (!legal.TryMaterialize(i,choices,out var action,out var data,out _) ||
                !LegalActionService.Validate(state,seat,action,data).Ok) continue;
            var score = BotDriver.EvaluatePractice(view,c,choices);
            string Id(string key) => data.GetProperty(key).GetString()!;
            void Add(string title,string reason) => options.Add((score,new(action,data,title,reason)));
            switch (action)
            {
                case "Attack":
                {
                    var attacker = Lookup(self,Id("attackerId"));
                    bool leader = data.GetProperty("targetIsLeader").GetBoolean();
                    var target = leader ? opponent.Leader : Lookup(opponent,Id("targetId"));
                    var power = state.CurrentPowerOf(seat,attacker);
                    var defense = state.CurrentPowerOf(1-seat,target);
                    if (power < defense) score -= 650;
                    else score += Math.Min(100,(power-defense)/100);
                    Add($"{attacker.Info.Name} → {(leader ? "对方领航" : target.Info.Name)}",
                        $"{power} 对 {defense}。" + (power < defense ? "面板不足，需靠攻击效果补足。" :
                        $"对方需要额外 {((power-defense)/1000+1)*1000} 点千位反击。" +
                        (leader && opponent.LifeCount == 0 ? "零生命，命中可结束对局。" : "注意阻挡与反击。")));
                    break;
                }
                case "AttachDon":
                {
                    var card = Id("targetId") == "leader" ? self.Leader : Lookup(self,Id("targetId"));
                    int count = data.GetProperty("count").GetInt32();
                    int power = state.CurrentPowerOf(seat,card);
                    var target = state.CurrentPowerOf(1-seat,opponent.Leader);
                    if (card.IsTapped) score -= 350;
                    if (power < target && power+count*1000 >= target) score += 80-count;
                    Add($"给{card.Info.Name}附加 {count} 咚",
                        $"常规加成下 {power} → {power+count*1000}，剩 {self.ActiveDonCount-count} 活跃咚。" +
                        (card.IsTapped ? "已休息，需额外效果才能再攻击。" : $"对方领航 {target}。"));
                    break;
                }
                case "PlayCard":
                case "PlayCounter":
                {
                    var card = self.Hand[data.GetProperty("handIndex").GetInt32()];
                    int cost = state.HandPlayCost(seat,card);
                    var counter = Effects.HandStaticCounter.Value(state,seat,card);
                    if (action == "PlayCard")
                        Add("打出"+Name(card), $"当前费用 {cost}，手牌减少 1 张。" +
                            (counter > 0 ? $"放弃 {counter} 点手牌反击。" : "可保留其他反击资源。") +
                            (data.TryGetProperty("overflowTrashCardId",out var id) ? "需替换"+Lookup(self,id.GetString()!).Info.Name+"。" : ""));
                    else if (data.GetProperty("useCounterIcon").GetBoolean())
                        Add("反击 · "+Name(card), $"增加 {counter} 点战斗力量，剩余 {self.Hand.Count-1} 张手牌。"+Battle(counter));
                    else Add("反击效果 · "+Name(card),"消耗手牌发动效果，请核对费用与目标。");
                    break;
                }
                case "DeclareBlocker":
                    Add("阻挡 · "+Name(Lookup(self,Id("blockerId"))),"转移攻击，保留原目标，阻挡者将承担战斗。");
                    break;
                case "PassBlock": Add("不阻挡","保留阻挡者，进入反击窗口。"+Battle(0)); break;
                case "PassCounter": Add("结束反击","不再消耗手牌。"+Battle(0)); break;
                case "UseEffect": Add("发动 · "+Name(Lookup(self,Id("sourceId"))),"使用当前可发动的效果，后续目标由你选择。"); break;
                case "EndTurn": Add("结束回合",$"保留 {self.ActiveDonCount} 活跃咚、{self.Hand.Count} 张手牌应对下一回合。"); break;
            }
        }
        if (options.Count == 0) throw new ArgumentException("当前没有可分析的常规动作，请切换到行动方");
        var ranked = options.OrderByDescending(x => x.Score).Select(x => x.Move).ToArray();
        // 先展示不同类型的走法，避免近似的咚分配挤掉攻击或出牌建议。
        return ranked.DistinctBy(x => x.Action).Concat(ranked).DistinctBy(x => x.Title).Take(4).ToArray();

        string Battle(int extra)
        {
            if (state.CurrentBattle is not { } battle) return "";
            var target = battle.ReplacedByBlockerCardId ?? battle.TargetCardId;
            var a = state.CurrentPowerOf(1-seat,Lookup(opponent,battle.AttackerCardId.ToString()))+battle.AttackerBattleBonus;
            var d = state.CurrentPowerOf(seat,target == null ? self.Leader : Lookup(self,target.ToString()!))+battle.DefenderBattleBonus+extra;
            return $"面板 {d} 对 {a}，"+(d > a ? "可挡住这一击。" : $"仍会被命中，还需超过 {a-d} 点。");
        }
    }
}
