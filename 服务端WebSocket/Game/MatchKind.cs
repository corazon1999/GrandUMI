namespace GrandUMI.Game;

/// <summary>对局来源；用于统计口径与后续按模式分析。</summary>
public enum MatchKind
{
    /// <summary>旧恢复日志或未显式标注来源的真人对局。</summary>
    UnknownHuman,
    /// <summary>旧客户端进入的普通公开匹配，按休闲对局处理。</summary>
    Matchmaking,
    Casual,
    Ranked,
    RankedWild,
    RoomCode,
    Friendly,
    Bot,
    /// <summary>遵循当前环境禁限卡表的休闲公开匹配。</summary>
    CasualStandard,
    /// <summary>放宽标准轮换限制的休闲公开匹配；仍执行官网禁卡表。新建对局使用此值，旧快照 Casual 仍可恢复。</summary>
    CasualWild,
    /// <summary>航海王卡牌海克斯模式；使用独立权威选秀与海克斯规则，不计入排位或普通 Leader 统计。</summary>
    Hex,
    /// <summary>玩家自办赛事对局；独立结算，不计入排位与普通领航统计。</summary>
    Tournament,
    /// <summary>开放全卡池并应用禁卡表的独立公开队列。</summary>
    NewCardExpansion,
}
