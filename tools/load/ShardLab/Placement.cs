namespace ShardLab;

// 网关按一个休闲队列分配席位。房间归属由实际建房的进程登记，不依赖消息到达顺序。
internal sealed class Placement(int count, RoomIndex rooms)
{
    private readonly object _gate = new();
    private readonly Dictionary<string, int> _players = new(StringComparer.Ordinal);
    private readonly Dictionary<string, CancellationTokenSource> _online = new(StringComparer.Ordinal);
    private readonly int[] _loads = new int[count];
    private int _next;

    public void Bind(string account, CancellationTokenSource connection)
    {
        CancellationTokenSource? replaced;
        lock (_gate)
        {
            _online.TryGetValue(account, out replaced);
            _online[account] = connection;
        }
        // 中止旧链路的回调不得在目录锁中执行。旧会话的迟到清理不能删除新绑定。
        try { replaced?.Cancel(); } catch (ObjectDisposedException) { }
    }

    public void Leave(string account, CancellationTokenSource connection)
    {
        lock (_gate)
        {
            if (_online.GetValueOrDefault(account) != connection) return;
            _online.Remove(account);
            if (_players.Remove(account, out var node)) _loads[node]--;
        }
    }

    public int? Resume(string account, CancellationTokenSource connection)
    {
        lock (_gate)
        {
            RequireCurrent(account, connection);
            if (_players.TryGetValue(account, out var existing)) return existing;
            if (rooms.NodeForPlayer(account) is not int owner) return null;
            _players.Add(account, owner);
            _loads[owner]++;
            return owner;
        }
    }

    public int Assign(string account, CancellationTokenSource connection, Func<int, bool> ready)
    {
        lock (_gate)
        {
            if (Resume(account, connection) is int existing) return existing;
            // 先补齐同一进程上的落单席位，再按最少已分配席位轮转。
            var best = -1;
            for (var offset = 0; offset < count; offset++)
            {
                var i = (_next + offset) % count;
                if (!ready(i)) continue;
                if ((_loads[i] & 1) != 0) { best = i; break; }
                if (best < 0 || _loads[i] < _loads[best]) best = i;
            }
            if (best < 0) throw new IOException("没有可接收新房间的进程");
            _next = (best + 1) % count;
            _players.Add(account, best);
            _loads[best]++;
            return best;
        }
    }

    public int? Locate(string room) =>
        rooms.TryResolve(room, out var binding) ? int.Parse(binding.NodeId) : null;

    private void RequireCurrent(string account, CancellationTokenSource connection)
    {
        if (_online.GetValueOrDefault(account) != connection)
            throw new IOException("连接已被取代");
    }

    public (int Rooms, int Waiting, int Online, int[] Loads) Snapshot()
    {
        var active = rooms.Snapshot().Count;
        lock (_gate) return (active, Math.Max(0, _players.Count - 2 * active), _online.Count, [.. _loads]);
    }
}
