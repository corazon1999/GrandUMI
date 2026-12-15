using Microsoft.Data.Sqlite;

namespace ShardLab;

internal static class PlacementChecks
{
    public static void Run()
    {
        static void Check(bool value)
        {
            if (!value) throw new InvalidOperationException("分片归属断言失败");
        }
        static void Reject(Action action)
        {
            try { action(); }
            catch (IOException) { return; }
            catch (SqliteException e) when (e.SqliteErrorCode == 19) { return; }
            throw new InvalidOperationException("未拒绝冲突或失效的房间操作");
        }

        var root = Lab.NewRoot();
        using var directory = new RoomIndex(root);
        using var first = new RoomIndex(root, 0);
        using var second = new RoomIndex(root, 1);
        var map = new Placement(4, directory);
        var clients = Enumerable.Range(0, 800).Select(_ => new CancellationTokenSource()).ToArray();
        Parallel.For(0, clients.Length, i =>
        {
            var id = i.ToString();
            map.Bind(id, clients[i]);
            var node = map.Assign(id, clients[i], _ => true);
            Check(node == map.Assign(id, clients[i], _ => true));
        });
        Check(map.Snapshot().Loads.All(n => n == 200));
        for (var i = 0; i < clients.Length; i++)
        {
            map.Leave(i.ToString(), clients[i]);
            clients[i].Dispose();
        }
        Check(map.Snapshot().Loads.All(n => n == 0));
        first.Register("room", "a", "b");
        Check(map.Locate("room") == 0 && directory.NodeForPlayer("b") == 0);
        Reject(() => second.Register("room", "c", "d"));
        Reject(() => second.Register("other", "c", "a"));
        second.Unregister("room");
        Check(map.Locate("room") == 0 && map.Locate("other") is null && directory.NodeForPlayer("c") is null);
        using var next = new CancellationTokenSource();
        using var latest = new CancellationTokenSource();
        map.Bind("a", next);
        map.Bind("a", latest);
        Check(next.IsCancellationRequested);
        map.Leave("a", next);
        Reject(() => map.Assign("a", next, _ => true));
        Check(map.Resume("a", latest) == 0);
        map.Leave("a", latest);
        Check(directory.NodeForPlayer("a") == 0);
        first.Unregister("room");
        Check(map.Locate("room") is null && directory.NodeForPlayer("a") is null);
        using var fresh = new CancellationTokenSource();
        map.Bind("new", fresh);
        Reject(() => map.Assign("new", fresh, _ => false));
        Check(map.Assign("new", fresh, i => i == 3) == 3);
        Check(Peer.AcceptReply("MsgLogin", "MsgOnlineCount") == false);
        Check(Peer.AcceptReply("MsgSecret", "MsgSecret"));
        Reject(() => Peer.AcceptReply("MsgLogin", "MsgGameState"));
        Console.WriteLine("分片自检通过：并发分配、回包交错、重连、迟到清理、房间与账号冲突回滚、终局释放、节点摘除。");
    }
}
