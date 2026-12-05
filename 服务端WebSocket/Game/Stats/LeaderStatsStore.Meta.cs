using System.Globalization;
using System.IO.Compression;
using Microsoft.AspNetCore.Http;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace GrandUMI.Game.Stats;

public sealed partial class LeaderStatsStore
{
    private static readonly JsonSerializerOptions MetaJson = new(JsonSerializerDefaults.Web);
    // 日期取自规则变更发布记录，以北京时间自然日划分；更早记录作为一个历史区间展示。
    private sealed record MetaEra(string Key, string Label, DateOnly Start);
    private static readonly MetaEra[] MetaCalendar = [
        new("early","统一卡池前",DateOnly.MinValue),
        new("unified","统一标准卡池（2026-11-25 起）",new(2026,11,25))
    ];
    private static readonly string[] MetaQueues = ["all", "ranked", "casual"];
    private static readonly string[] MetaFormats = ["all", "standard", "wild"];
    private static IEnumerable<string> MetaEras => MetaCalendar.Select(era => era.Key).Prepend("all");
    private sealed record MetaFact(int P0, int P1, string L0, string L1, int Winner, int First, int Turns,
        string[][] Hands, MetaSeatFact[]? Extra);
    private sealed record MetaDeckList(string Signature, (string Card, int Copies)[] Cards);
    private sealed record MetaTurnPlay(string Combo, string[] Cards);
    private sealed record MetaSeatFact(MetaDeckList Deck, string[] Opening, bool Redraw, MetaTurnPlay[] Turns, int? TurnsReached, int? Attacks, int? AtLeader);
    private sealed record MetaBucket(DateOnly Day, string Queue, string Format, bool Elite);
    private sealed record MetaGroup(int Id, MetaBucket Bucket, List<MetaFact> Games);
    private string MetaPath => _databasePath + ".meta-v1.db";
    private SqliteConnection OpenMeta(bool write)
    {
        var db = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = MetaPath,
            Mode = write ? SqliteOpenMode.ReadWriteCreate : SqliteOpenMode.ReadOnly,
            Cache = SqliteCacheMode.Private,
            Pooling = false,
            DefaultTimeout = 5
        }.ToString());
        db.Open();
        return db;
    }

    private List<MetaGroup> ReadMetaGroups(DateTime now, CancellationToken token)
    {
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder(_leaderboardConnectionString)
        { Mode = SqliteOpenMode.ReadOnly, Cache = SqliteCacheMode.Private }.ToString());
        db.Open();
        using var tx = db.BeginTransaction(deferred: true);
        using var cmd = db.CreateCommand();
        cmd.Transaction = tx;
        bool Exists(string name)
        {
            cmd.CommandText = "SELECT 1 FROM sqlite_schema WHERE type='table' AND name=$name";
            cmd.Parameters.Clear();
            cmd.Parameters.AddWithValue("$name", name);
            return cmd.ExecuteScalar() is not null;
        }
        bool hands = Exists("match_starting_hand_cards"), extra = Exists("match_meta_samples");
        string Hand(int seat) => hands
            ? $"(SELECT group_concat(h.card_number, ',') FROM match_starting_hand_cards h WHERE h.match_id=m.match_id AND h.player_index={seat})"
            : "NULL";
        cmd.Parameters.Clear();
        cmd.CommandText = $"""
            SELECT m.ended_at_utc,m.match_kind,m.player0_key,m.player1_key,m.player0_leader,m.player1_leader,
              m.winner_index,m.first_player_index,m.turn_count,{Hand(0)},{Hand(1)},{(extra ? "x.payload" : "NULL")}
            FROM match_results m {(extra ? "LEFT JOIN match_meta_samples x ON x.match_id=m.match_id" : "")}
            WHERE {BuildReadableEligibilitySql()} AND m.match_kind IN ({LeaderStatsEligibilityPolicy.PublicMatchKindsSql})
              AND m.winner_index IN (0,1) AND m.ended_at_utc <= $until
              AND m.finish_reason NOT LIKE '%断线%' AND LOWER(m.finish_reason) NOT LIKE '%disconnect%'
            """;
        cmd.Parameters.AddWithValue("$until", ToDatabaseUtc(now));
        var players = new Dictionary<string, int>(StringComparer.Ordinal);
        var cards = new Dictionary<string, string>(StringComparer.Ordinal);
        int Player(string key) => players.TryGetValue(key, out var id) ? id : players[key] = players.Count;
        string Card(string code) => cards.TryGetValue(code, out var item) ? item : cards[code] = code;
        // 同一牌表与常见出牌序列跨对局共享，小时快照构建期间只保留一份卡号和张数。
        var decks = new Dictionary<string, MetaDeckList>(StringComparer.Ordinal);
        var plays = new Dictionary<string, MetaTurnPlay>(StringComparer.Ordinal);
        MetaTurnPlay Turn(List<string> sequence)
        {
            var combo = string.Join(" → ", sequence);
            if (!plays.TryGetValue(combo, out var turn)) plays[combo] = turn = new(combo, sequence.Distinct().Select(Card).ToArray());
            return turn;
        }
        MetaSeatFact Compact(MetaSeatSample seat)
        {
            var signature = string.Join(',', seat.Deck);
            if (!decks.TryGetValue(signature, out var deck))
            {
                var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(signature))).ToLowerInvariant();
                decks[signature] = deck = new(hash, seat.Deck.GroupBy(Card).Select(g => (g.Key, g.Count())).ToArray());
            }
            return new(deck, seat.Opening.Distinct().Select(Card).ToArray(), seat.Redraw, seat.Turns.Select(Turn).ToArray(), seat.TurnsReached, seat.Attacks, seat.AtLeader);
        }
        using var rows = cmd.ExecuteReader();
        string[] HandAt(int i) => rows.IsDBNull(i) ? [] : rows.GetString(i).Split(',').Select(Card).ToArray();
        var groups = new Dictionary<MetaBucket, List<MetaFact>>();
        while (rows.Read())
        {
            token.ThrowIfCancellationRequested();
            var day = DateOnly.FromDateTime(DateTimeOffset.Parse(rows.GetString(0), CultureInfo.InvariantCulture).UtcDateTime.AddHours(8));
            var kind = rows.GetString(1);
            var sample = rows.IsDBNull(11) ? null : JsonSerializer.Deserialize<MetaMatchSample>(rows.GetString(11));
            var bucket = new MetaBucket(day, kind.StartsWith("Ranked", StringComparison.Ordinal) ? "ranked" : "casual",
                kind switch { "Ranked" or "CasualStandard" => "standard", "RankedWild" or "CasualWild" => "wild", _ => "unknown" },
                sample?.BothTopFifth == true);
            if (!groups.TryGetValue(bucket, out var games)) groups[bucket] = games = [];
            games.Add(new(Player(rows.GetString(2)), Player(rows.GetString(3)), Card(rows.GetString(4)), Card(rows.GetString(5)),
                rows.GetInt32(6), rows.GetInt32(7), rows.GetInt32(8), [HandAt(9), HandAt(10)], sample?.Seats.Select(Compact).ToArray()));
        }
        return groups.Select((entry, id) => new MetaGroup(id, entry.Key, entry.Value)).ToList();
    }

    internal void PublishMetaReports(DateTime now, CancellationToken token = default)
    {
        Initialize();
        var groups = ReadMetaGroups(now, token);
        using var db = OpenMeta(true);
        using var setup = db.CreateCommand();
        setup.CommandText = """
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS meta_versions(version TEXT PRIMARY KEY,source TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS meta_scopes(version TEXT,scope TEXT,bundle INTEGER,since TEXT,until TEXT,PRIMARY KEY(version,scope)) WITHOUT ROWID;
            CREATE TABLE IF NOT EXISTS meta_parts(version TEXT,bundle INTEGER,section TEXT,leader TEXT,data BLOB,PRIMARY KEY(version,bundle,section,leader)) WITHOUT ROWID;
            """;
        setup.ExecuteNonQuery();
        var version = now.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);
        using var tx = db.BeginTransaction();
        using var part = db.CreateCommand();
        part.Transaction = tx;
        part.CommandText = "INSERT INTO meta_parts VALUES($v,$n,$s,$l,$d)";
        part.Parameters.AddWithValue("$v", version);
        var bundleParam = part.Parameters.Add("$n", SqliteType.Integer);
        var sectionParam = part.Parameters.Add("$s", SqliteType.Text);
        var leaderParam = part.Parameters.Add("$l", SqliteType.Text);
        var dataParam = part.Parameters.Add("$d", SqliteType.Blob);
        void Save(string section, string leader, object value)
        {
            sectionParam.Value = section; leaderParam.Value = leader;
            using var stream = new MemoryStream();
            using (var zip = new BrotliStream(stream, CompressionLevel.Fastest, true))
                JsonSerializer.Serialize(zip, value, MetaJson);
            dataParam.Value = stream.ToArray();
            part.ExecuteNonQuery();
        }
        using var scope = db.CreateCommand();
        scope.Transaction = tx;
        scope.CommandText = "INSERT INTO meta_scopes VALUES($v,$key,$n,$a,$b)";
        scope.Parameters.AddWithValue("$v", version);
        var scopeKey = scope.Parameters.Add("$key", SqliteType.Text);
        var scopeNumber = scope.Parameters.Add("$n", SqliteType.Integer);
        var since = scope.Parameters.Add("$a", SqliteType.Text);
        var until = scope.Parameters.Add("$b", SqliteType.Text);
        var today = DateOnly.FromDateTime(now.ToUniversalTime().AddHours(8));
        var bundles = new Dictionary<string, int>();
        string Date(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        foreach (var era in MetaEras)
            foreach (var period in new[] { "7d", "30d", "all" })
                foreach (var queue in MetaQueues)
                    foreach (var format in MetaFormats)
                        foreach (var level in new[] { "all", "elite" })
                        {
                            token.ThrowIfCancellationRequested();
                            var calendarIndex = Array.FindIndex(MetaCalendar, item => item.Key == era);
                            var earliest = calendarIndex < 0 ? DateOnly.MinValue : MetaCalendar[calendarIndex].Start;
                            var end = calendarIndex >= 0 && calendarIndex + 1 < MetaCalendar.Length && MetaCalendar[calendarIndex + 1].Start <= today
                                ? MetaCalendar[calendarIndex + 1].Start.AddDays(-1) : today;
                            var candidates = groups.Where(g => (queue == "all" || g.Bucket.Queue == queue)
                                && (format == "all" || g.Bucket.Format == format) && (level != "elite" || g.Bucket.Elite)
                                && g.Bucket.Day >= earliest && g.Bucket.Day <= end).ToArray();
                            var days = period == "7d" ? 7 : period == "30d" ? 30 : 0;
                            var start = days == 0 ? earliest : end.AddDays(1 - days);
                            if (start < earliest) start = earliest;
                            var included = candidates.Where(g => g.Bucket.Day >= start && g.Bucket.Day <= end).ToArray();
                            var prior = days == 0 || start.AddDays(-days) < earliest ? Array.Empty<MetaGroup>()
                                : candidates.Where(g => g.Bucket.Day >= start.AddDays(-days) && g.Bucket.Day < start).ToArray();
                            var fingerprint = string.Join(',', included.Select(g => g.Id)) + "/" + string.Join(',', prior.Select(g => g.Id));
                            if (!bundles.TryGetValue(fingerprint, out var bundle))
                            {
                                bundles[fingerprint] = bundle = bundles.Count;
                                bundleParam.Value = bundle;
                                WriteMetaBundle(included, prior, Save, token);
                            }
                            scopeKey.Value = string.Join('/', period, era, queue, format, level);
                            scopeNumber.Value = bundle;
                            since.Value = start == DateOnly.MinValue ? (included.Length == 0 ? DBNull.Value : Date(included.Min(g => g.Bucket.Day))) : Date(start);
                            until.Value = Date(end);
                            scope.ExecuteNonQuery();
                        }
        using var publish = db.CreateCommand();
        publish.Transaction = tx;
        publish.CommandText = """
            INSERT INTO meta_versions VALUES($v,$source);
            DELETE FROM meta_versions WHERE source<>$source OR version NOT IN (SELECT version FROM meta_versions WHERE source=$source ORDER BY version DESC LIMIT 2);
            DELETE FROM meta_parts WHERE version NOT IN (SELECT version FROM meta_versions);
            DELETE FROM meta_scopes WHERE version NOT IN (SELECT version FROM meta_versions);
            """;
        publish.Parameters.AddWithValue("$v", version);
        publish.Parameters.AddWithValue("$source", _leaderboardDatabasePath);
        publish.ExecuteNonQuery();
        token.ThrowIfCancellationRequested();
        tx.Commit();
    }

    internal IResult ReadMetaReport(IQueryCollection query)
    {
        string Param(string name, string fallback) => query.TryGetValue(name, out var value) ? value.ToString() : fallback;
        var section = Param("section", "board");
        if (section is not ("board" or "overview" or "pairs" or "decks" or "opening" or "matrix" or "pair"))
            return Results.BadRequest("未知统计栏目。");
        if (!File.Exists(MetaPath)) return Results.StatusCode(503);
        using var db = OpenMeta(false);
        using var tx = db.BeginTransaction(deferred: true);
        using var cmd = db.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='meta_versions'";
        if (cmd.ExecuteScalar() is null) return Results.StatusCode(503);
        cmd.CommandText = "SELECT version FROM meta_versions WHERE source=$source AND ($v='' OR version=$v) ORDER BY version DESC LIMIT 1";
        cmd.Parameters.AddWithValue("$source", _leaderboardDatabasePath);
        var requested = Param("version", "");
        cmd.Parameters.AddWithValue("$v", requested);
        if (cmd.ExecuteScalar() is not string version) return Results.StatusCode(requested == "" ? 503 : 409);
        cmd.Parameters.Clear();
        cmd.CommandText = "SELECT bundle,since,until FROM meta_scopes WHERE version=$v AND scope=$key";
        cmd.Parameters.AddWithValue("$v", version);
        var today = DateOnly.FromDateTime(DateTimeOffset.Parse(version, CultureInfo.InvariantCulture).UtcDateTime.AddHours(8));
        var currentEra = MetaCalendar.Last(item => item.Start <= today).Key;
        var requestedEra = Param("era", "current");
        var eraKey = requestedEra == "current" ? currentEra : requestedEra;
        cmd.Parameters.AddWithValue("$key", string.Join('/', Param("period", "7d"), eraKey, Param("queue", "all"), Param("format", "all"), Param("level", "all")));
        int bundle; string? since; string until;
        using (var scope = cmd.ExecuteReader())
        {
            if (!scope.Read()) return Results.BadRequest("无效的统计筛选。");
            bundle = scope.GetInt32(0); since = scope.IsDBNull(1) ? null : scope.GetString(1); until = scope.GetString(2);
        }
        cmd.CommandText = "SELECT data FROM meta_parts WHERE version=$v AND bundle=$n AND section=$s AND leader=$l";
        cmd.Parameters.AddWithValue("$n", bundle);
        var sec = cmd.Parameters.Add("$s", SqliteType.Text);
        var id = cmd.Parameters.Add("$l", SqliteType.Text);
        JsonElement? Read(string name, string leader)
        {
            sec.Value = name; id.Value = leader;
            if (cmd.ExecuteScalar() is not byte[] bytes) return null;
            using var zip = new BrotliStream(new MemoryStream(bytes), CompressionMode.Decompress);
            return JsonSerializer.Deserialize<JsonElement>(zip);
        }
        var leader = Param("leader", "");
        object? data;
        if (section == "matrix")
        {
            var ids = Param("ids", "").Split(',', StringSplitOptions.RemoveEmptyEntries).Distinct().ToArray();
            if (ids.Length > 21 || ids.Any(i => i.Length > 32)) return Results.BadRequest("矩阵最多显示 21 位领航。");
            var selected = ids.ToHashSet();
            data = ids.ToDictionary(i => i, i => (Read("pairs", i)?.EnumerateArray() ?? Enumerable.Empty<JsonElement>())
                .Where(row => selected.Contains(row.GetProperty("code").GetString()!)).ToArray());
        }
        else if (section == "pair")
        {
            var opponent = Param("opponent", "");
            data = Read("pairs", leader)?.EnumerateArray().Where(row => row.GetProperty("code").GetString() == opponent).Select(row => (JsonElement?)row).FirstOrDefault();
        }
        else data = Read(section, section == "board" ? "" : leader);
        return Results.Json(new
        {
            version,
            since,
            until,
            data,
            currentEra,
            environments = section == "board" ? MetaCalendar.Where(item => item.Start <= today).ToDictionary(item => item.Key, item => item.Label) : null
        });
    }
}
