namespace GrandUMI.Game.Stats;

// 此记录仅写入已结束的有效公开对局。公开接口只发布跨对局汇总。
public sealed record MetaSeatSample(string[] Deck, string[] Opening, bool Redraw, List<string>[] Turns, int? TurnsReached = null, int? Attacks = null, int? AtLeader = null);
public sealed record MetaMatchSample(MetaSeatSample[] Seats, bool? BothTopFifth);

public sealed class MetaGameCapture
{
    public string[][] Decks { get; } = [[], []];
    public string[][] Opening { get; } = [[], []];
    public bool?[] Redraw { get; } = [null, null];
    public bool? BothTopFifth { get; set; }
    public int[] OwnTurns { get; } = [0, 0];
    private readonly List<string>[][] _turns = [CreateTurns(), CreateTurns()];
    private static List<string>[] CreateTurns() => Enumerable.Range(0, 6).Select(_ => new List<string>()).ToArray();

    private readonly int[] _attacks = [0, 0];
    private readonly int[] _atLeader = [0, 0];

    public void AttackDeclared(int seat, bool atLeader)
    {
        _attacks[seat]++;
        if (atLeader) _atLeader[seat]++;
    }

    public void Played(int seat, int ownTurn, string card)
    {
        if (ownTurn is >= 1 and <= 6) _turns[seat][ownTurn - 1].Add(card);
    }

    public MetaMatchSample? Finish()
    {
        if (Redraw.Any(value => !value.HasValue) || Decks.Any(deck => deck.Length == 0)) return null;
        return new(Enumerable.Range(0, 2).Select(i => new MetaSeatSample(
            Decks[i], Opening[i], Redraw[i]!.Value, _turns[i], OwnTurns[i], _attacks[i], _atLeader[i])).ToArray(), BothTopFifth);
    }
}
