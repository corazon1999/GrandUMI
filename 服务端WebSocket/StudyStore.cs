using GrandUMI.Game;
using Microsoft.Data.Sqlite;
using System.Text.Json;

namespace GrandUMI;

// 与账号库分开存储。公开题只保留抽象攻防数值，练习存档永远不走公开接口。
internal sealed class StudyStore
{
    private readonly string _connection;
    internal sealed record Question(string id, string author, int power, int attack, int next, int answers, long expires);

    internal StudyStore(string path)
    {
        _connection = new SqliteConnectionStringBuilder { DataSource = path, DefaultTimeout = 2, Pooling = false }.ToString();
        using var db = Open();
        using var command = db.CreateCommand();
        command.CommandText = """
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS notebook (owner TEXT PRIMARY KEY, archive TEXT, pen TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS puzzle (id TEXT PRIMARY KEY, owner TEXT NOT NULL, power INTEGER NOT NULL,
                attack INTEGER NOT NULL, next INTEGER NOT NULL, expires INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS by_author ON puzzle(owner);
            CREATE TABLE IF NOT EXISTS solved (puzzle TEXT, player TEXT, PRIMARY KEY(puzzle,player));
            """;
        command.ExecuteNonQuery();
    }

    private SqliteConnection Open()
    {
        var db = new SqliteConnection(_connection);
        db.Open();
        return db;
    }

    private static SqliteCommand Command(SqliteConnection db, string sql, string owner, string id = "")
    {
        var cmd = db.CreateCommand();
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("$owner", owner);
        cmd.Parameters.AddWithValue("$id", id);
        cmd.Parameters.AddWithValue("$now", DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        return cmd;
    }

    internal void Save(string owner, PracticeGame.Archive data)
    {
        using var db = Open();
        using var cmd = Command(db, """
            INSERT INTO notebook VALUES ($owner,$data,hex(randomblob(5)))
            ON CONFLICT(owner) DO UPDATE SET archive=excluded.archive
            """, owner);
        cmd.Parameters.AddWithValue("$data", JsonSerializer.Serialize(data));
        cmd.ExecuteNonQuery();
    }

    internal PracticeGame.Archive Load(string owner)
    {
        using var db = Open();
        using var cmd = Command(db, "SELECT archive FROM notebook WHERE owner=$owner", owner);
        if (cmd.ExecuteScalar() is string raw && JsonSerializer.Deserialize<PracticeGame.Archive>(raw) is { } archive)
            return archive;
        throw new ArgumentException("没有可用存档");
    }

    internal string Publish(string owner, int power, int attack, int next)
    {
        if (power is not (4000 or 5000 or 6000 or 7000) || attack % 1000 != 0 || next % 1000 != 0
            || attack < power || next < power || (long)attack + next > power * 2 + 4000)
            throw new ArgumentException("请设置两次有效攻击，总计需要的反击值不得超过 6000");
        var id = Guid.NewGuid().ToString("N");
        using var db = Open();
        using var tx = db.BeginTransaction();
        using var cmd = Command(db, """
            INSERT OR IGNORE INTO notebook VALUES ($owner,NULL,hex(randomblob(5)));
            DELETE FROM solved WHERE puzzle IN (SELECT id FROM puzzle WHERE expires <= $now AND owner=$owner);
            DELETE FROM puzzle WHERE owner=$owner AND expires <= $now;
            INSERT INTO puzzle SELECT $id,$owner,$power,$attack,$next,$now+2592000
            WHERE (SELECT COUNT(*) FROM puzzle WHERE owner=$owner)<20;
            SELECT changes();
            """, owner, id);
        cmd.Transaction = tx;
        cmd.Parameters.AddWithValue("$power", power);
        cmd.Parameters.AddWithValue("$attack", attack);
        cmd.Parameters.AddWithValue("$next", next);
        if (Convert.ToInt64(cmd.ExecuteScalar()) != 1) throw new ArgumentException("最多保留 20 份分享，请先撤回旧题");
        tx.Commit();
        return id;
    }

    internal void Withdraw(string owner, string id)
    {
        using var db = Open();
        using var cmd = Command(db, """
            DELETE FROM solved WHERE puzzle=$id AND EXISTS(SELECT 1 FROM puzzle WHERE owner=$owner AND id=$id);
            DELETE FROM puzzle WHERE id=$id AND owner=$owner;
            """, owner, id);
        cmd.ExecuteNonQuery();
    }

    internal void Solved(string owner, string id)
    {
        using var db = Open();
        using var cmd = Command(db, """
            INSERT OR IGNORE INTO solved SELECT $id,$owner FROM puzzle
            WHERE id=$id AND owner<>$owner AND expires>$now
            """, owner, id);
        cmd.ExecuteNonQuery();
    }

    private Question[] Query(string owner, string id, bool mine)
    {
        using var db = Open();
        using var cmd = Command(db, """
            SELECT id,pen,power,attack,next,(SELECT COUNT(*) FROM solved WHERE solved.puzzle=puzzle.id),expires
            FROM puzzle JOIN notebook USING(owner) WHERE expires>$now AND
            """ + (mine ? " owner=$owner ORDER BY expires DESC,puzzle.rowid DESC" : " id=$id"), owner, id);
        using var r = cmd.ExecuteReader();
        var result = new List<Question>();
        while (r.Read()) result.Add(new(r.GetString(0),r.GetString(1),r.GetInt32(2),r.GetInt32(3),r.GetInt32(4),r.GetInt32(5),r.GetInt64(6)));
        return result.ToArray();
    }

    internal Question? Read(string id) => Query("", id, false).FirstOrDefault();
    internal Question[] List(string owner) => Query(owner, "", true);
}

public static partial class WebSocketBridge
{
    internal static StudyStore Studies { get; set; } = null!;

    private static void OnStudy(WsSession session, Dictionary<string, JsonElement> msg)
    {
        if (session.Account is not { } owner || !IsCurrentAccountSession(session)
            || Str(msg,"requestId") is not { Length: > 0 and <= 64 } requestId) return;
        var id = Str(msg,"id") ?? "";
        void Reply(string? error = null, object? data = null) =>
            Send(session.SessionId, new { proto = "MsgStudy", requestId, error, data });
        if (id.Length > 32 || !session.TryConsumeRateLimit("study", capacity: 10, refillPerSecond: 2))
        {
            Reply("操作过于频繁或链接无效，请稍后再试");
            return;
        }
        try
        {
            switch (Str(msg,"operation"))
            {
                case "save":
                    var practice = session.Practice;
                    if (practice is null || !practice.TryRun(() =>
                    {
                        Studies.Save(owner, practice.Save(Int(msg,"revision",-1)));
                        Reply();
                        return Task.CompletedTask;
                    }, _ => Reply("请在练习操作结算后重新保存"))) Reply("当前没有可保存的空闲练习桌");
                    return;
                case "publish":
                    Reply(data: Studies.Publish(owner, Int(msg,"power"), Int(msg,"attack"), Int(msg,"next")));
                    return;
                case "list": Reply(data: Studies.List(owner)); return;
                case "withdraw": Studies.Withdraw(owner,id); Reply(); return;
                case "solved": Studies.Solved(owner,id); Reply(); return;
                default: Reply("不支持的练习操作"); return;
            }
        }
        catch (ArgumentException ex) { Reply(ex.Message); }
        catch (Exception) { Reply("练习服务暂时不可用，请稍后再试"); }
    }
}
