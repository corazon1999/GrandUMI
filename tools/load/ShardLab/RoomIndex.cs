using System.Globalization;
using GrandUMI.Cluster;
using GrandUMI.Game;
using Microsoft.Data.Sqlite;

namespace ShardLab;

// 每个实验使用一份新目录。同机各进程只共享路由元数据，牌桌和对局日志由房间进程独占。
internal sealed class RoomIndex : IRoomPlacementDirectory, IDisposable
{
    private readonly SqliteConnection _db;
    private readonly object _gate = new();
    public string LocalNodeId { get; }

    public RoomIndex(string root, int? index = null)
    {
        LocalNodeId = index?.ToString(CultureInfo.InvariantCulture) ?? "gateway";
        _db = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = Path.Combine(root, "room-index.db"),
            Mode = index is null ? SqliteOpenMode.ReadWriteCreate : SqliteOpenMode.ReadWrite,
            Pooling = false, ForeignKeys = true, DefaultTimeout = 3
        }.ToString());
        _db.Open();
        if (index is not null) return;
        using var create = _db.CreateCommand();
        create.CommandText = """
            PRAGMA journal_mode=WAL;
            CREATE TABLE rooms(id TEXT PRIMARY KEY, node INTEGER NOT NULL, opened INTEGER NOT NULL);
            CREATE TABLE members(account TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE);
            """;
        create.ExecuteNonQuery();
    }

    public void RegisterLocal(string roomId)
    {
        var room = GameRoomManager.GetRoom(roomId) ?? throw new InvalidOperationException("房间尚未建好");
        Register(roomId, room.PlayerAccounts[0], room.PlayerAccounts[1]);
    }

    internal void Register(string roomId, string first, string second)
    {
        lock (_gate)
        {
            // 房间编号及两个账号同时占位。冲突时整个事务失败，绝不改写其他节点的房间。
            using var tx = _db.BeginTransaction(deferred: false);
            using var cmd = _db.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                INSERT INTO rooms VALUES($id, $node, $opened);
                INSERT INTO members VALUES($first, $id), ($second, $id);
                """;
            cmd.Parameters.AddWithValue("$id", roomId);
            cmd.Parameters.AddWithValue("$node", int.Parse(LocalNodeId, CultureInfo.InvariantCulture));
            cmd.Parameters.AddWithValue("$opened", DateTime.UtcNow.Ticks);
            cmd.Parameters.AddWithValue("$first", first);
            cmd.Parameters.AddWithValue("$second", second);
            cmd.ExecuteNonQuery();
            tx.Commit();
        }
    }

    public void Unregister(string roomId)
    {
        lock (_gate)
        {
            using var cmd = _db.CreateCommand();
            cmd.CommandText = "DELETE FROM rooms WHERE id=$id AND node=$node";
            cmd.Parameters.AddWithValue("$id", roomId);
            cmd.Parameters.AddWithValue("$node", LocalNodeId);
            cmd.ExecuteNonQuery();
        }
    }

    public int? NodeForPlayer(string account)
    {
        lock (_gate)
        {
            using var cmd = _db.CreateCommand();
            cmd.CommandText = "SELECT node FROM rooms JOIN members ON rooms.id=members.room WHERE account=$account";
            cmd.Parameters.AddWithValue("$account", account);
            return cmd.ExecuteScalar() is long node ? checked((int)node) : null;
        }
    }

    public bool TryResolve(string roomId, out RoomPlacement placement)
    {
        var rooms = Read(roomId);
        placement = rooms.Count > 0 ? rooms[0] : null!;
        return rooms.Count > 0;
    }

    public IReadOnlyCollection<RoomPlacement> Snapshot() => Read(null);

    private List<RoomPlacement> Read(string? id)
    {
        lock (_gate)
        {
            using var cmd = _db.CreateCommand();
            cmd.CommandText = "SELECT id,node,opened FROM rooms" + (id is null ? "" : " WHERE id=$id");
            if (id is not null) cmd.Parameters.AddWithValue("$id", id);
            using var rows = cmd.ExecuteReader();
            var result = new List<RoomPlacement>();
            while (rows.Read()) result.Add(new RoomPlacement(rows.GetString(0), rows.GetString(1),
                new DateTime(rows.GetInt64(2), DateTimeKind.Utc)));
            return result;
        }
    }

    public void Dispose() => _db.Dispose();
}
