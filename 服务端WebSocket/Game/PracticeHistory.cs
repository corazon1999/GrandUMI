using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace GrandUMI.Game;

/// <summary>一局练习只保留一台引擎。路线共用祖先动作，节点编号不随回溯变化。</summary>
internal sealed class PracticeHistory
{
    internal const int MaxNodes = 512;
    internal const int MaxActionBytes = 16 * 1024;
    internal const int MaxHistoryBytes = 1024 * 1024;

    internal sealed class Node(int id, Node? parent, MatchReplay.ActionEntry? entry, string title, int bytes)
    {
        internal int Id { get; } = id;
        internal int Step { get; } = (parent?.Step ?? -1) + 1;
        internal Node? Parent { get; } = parent;
        internal MatchReplay.ActionEntry? Entry { get; } = entry;
        internal string Title { get; } = title;
        internal int Bytes { get; } = bytes;
        internal int NextSeat { get; set; }
        internal bool Terminal { get; set; }

        internal IEnumerable<MatchReplay.ActionEntry> Path()
        {
            var actions = new Stack<MatchReplay.ActionEntry>(Step);
            for (Node? node = this; node?.Entry != null; node = node.Parent)
                actions.Push(node.Entry);
            return actions;
        }
    }

    private readonly List<Node> _nodes = [new Node(0, null, null, "开局", 0)];
    private int _bytes;
    private int _cursor;
    internal Node Current => _nodes[_cursor];

    internal Node Lookup(int id) => id >= 0 && id < _nodes.Count
        ? _nodes[id] : throw new ArgumentException("找不到这个练习节点");

    internal Node Ancestor(int step)
    {
        if (step < 0 || step > Current.Step) throw new ArgumentException("回溯步骤超出范围");
        var target = Current;
        while (target.Step > step) target = target.Parent!;
        return target;
    }

    // 在提交给引擎前核对预算。只有动作合法且所有异步效果已稳定，才真正接入树中。
    internal string? Prepare(GameState state, int seat, string action, JsonElement data, out Node? target)
    {
        target = null;
        if (data.ValueKind != JsonValueKind.Object) return "练习动作参数无效";
        // 响应提示的原始消息还携带请求号与牌桌版本。它们不属于走法，不应生成重复分支。
        if (action == "PromptResponse" && data.TryGetProperty("promptId", out var promptId)
            && data.TryGetProperty("chosen", out var chosen))
            data = JsonSerializer.SerializeToElement(new { promptId, chosen });
        var bytes = Encoding.UTF8.GetByteCount(data.GetRawText());
        if (bytes > MaxActionBytes) return "本次练习动作超过 16 KB，请减少选择后重试";
        target = _nodes.Find(node => node.Parent == Current && node.Entry is { } entry
            && entry.PlayerIndex == seat && entry.Action == action && JsonElement.DeepEquals(entry.Data, data));
        if (target != null) return null;
        if (_nodes.Count >= MaxNodes || _bytes + bytes > MaxHistoryBytes)
            return "本局练习记录已达上限，仍可切换已有节点。请重新开局以尝试更多路线";

        var entry = new MatchReplay.ActionEntry(seat, action, data.Clone());
        target = new Node(_nodes.Count, Current, entry, Describe(state, entry), bytes);
        return null;
    }

    internal void Select(Node node, int nextSeat, bool terminal)
    {
        if (node.Id == _nodes.Count)
        {
            _nodes.Add(node);
            _bytes += node.Bytes;
        }
        node.NextSeat = nextSeat;
        node.Terminal = terminal;
        _cursor = node.Id;
    }

    // 不下发重放参数、卡牌实例编号、提示选择内容或随机种子。
    internal JsonNode Snapshot() => JsonSerializer.SerializeToNode(new
    {
        version = 1,
        current = _cursor,
        maxNodes = MaxNodes,
        bytes = _bytes,
        maxBytes = MaxHistoryBytes,
        nodes = _nodes.Select(node => new
        {
            id = node.Id,
            parent = node.Parent?.Id,
            step = node.Step,
            seat = node.Entry?.PlayerIndex,
            label = node.Title,
            terminal = node.Terminal,
        }),
    })!;

    private static string Describe(GameState state, MatchReplay.ActionEntry entry)
    {
        var data = entry.Data;
        bool Flag(string name) => data.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.True;
        var hand = state.Players[entry.PlayerIndex].Hand;
        var card = data.TryGetProperty("handIndex", out var raw) && raw.ValueKind == JsonValueKind.Number
            && raw.TryGetInt32(out var index) && index >= 0 && index < hand.Count
            ? " · " + hand[index].Info.Name : "";
        return entry.Action switch
        {
            "ChooseFirstPlayer" => Flag("goFirst") ? "选择先手" : "选择后手",
            "Mulligan" => Flag("redraw") ? "更换起手" : "保留手牌",
            "PlayCard" => "出牌" + card,
            "AttachDon" => data.TryGetProperty("targetId", out var target) && target.ValueKind == JsonValueKind.String
                && target.ValueEquals("leader")
                ? "赋予领航咚" : "赋予角色咚",
            "UndoAttachDon" => "撤回赋予",
            "DetachAllDon" => "移除咚",
            "Attack" => Flag("targetIsLeader") ? "攻击领航" : "攻击角色",
            "DeclareBlocker" => "阻挡",
            "PassBlock" => "不阻挡",
            "PlayCounter" => "反击" + card,
            "PassCounter" => "结束反击",
            "UseEffect" => "发动效果",
            "PromptResponse" => "处理效果选择",
            "EndTurn" => "结束回合",
            "Surrender" => "投降",
            "RequestDraw" => "提议平局",
            "RespondDraw" => Flag("accept") ? "同意平局" : "拒绝平局",
            _ => "练习动作",
        };
    }
}
