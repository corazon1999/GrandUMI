using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using GrandUMI.Game;
using GrandUMI.Game.Actions;

namespace GrandUMI.Training;

/// <summary>仅离线使用。按归档重放、逐步核对现场凭据，临时分片的生命周期限于本批次。</summary>
public sealed class HumanDataset
{
    private const string Samples = "samples.jsonl";
    private const string Manifest = "manifest.json";
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private readonly string _stage;
    private readonly ConcurrentDictionary<string, Match> _results = new(StringComparer.Ordinal);

    private sealed record Match(string Key, string SourceHash, string Artifact, string ReplayDigest,
        string Kind, string Split, int Count, int? Winner, bool Draw, int Turns, string? Rejection);

    private HumanDataset(string stage) => _stage = stage;

    internal static bool Eligible(ReplayConfiguration config) => !config.LeaderKeywordWildcard
        && config.MatchKind is MatchKind.Matchmaking or MatchKind.Casual or MatchKind.CasualStandard
            or MatchKind.CasualWild or MatchKind.Ranked or MatchKind.RankedWild or MatchKind.Friendly
            or MatchKind.RoomCode or MatchKind.Tournament or MatchKind.NewCardExpansion;

    internal static TrainingDatasetLineage Lineage(string id, string hash, string artifact)
    {
        var key = CanonicalJson.Sha256Utf8("grandumi.match.v1\n" + id);
        return new(key, hash, hash, artifact, 0, key, TrainingDatasetSourceKind.HumanVerified, true);
    }

    internal void Accept(VerifiedArtifactReplay replay, PreparedReplayMatch prepared, AdaptedMatchLog log)
    {
        var lineage = Lineage(replay.MatchId, replay.SourceFileHash, replay.EngineArtifactId);
        var result = replay.Decisions!;
        var terminal = replay.Terminal;
        var error = Validate(result, prepared, log, lineage);
        var match = new Match(lineage.MatchId, replay.SourceFileHash, replay.EngineArtifactId, replay.ReplayDigest,
            prepared.Header.Configuration.MatchKind.ToString()!, TrainingDatasetSplitPlanner.Assign(lineage.GroupKey),
            error is null ? result.Samples.Count : 0, terminal.WinnerIndex, terminal.IsDraw, terminal.TurnCount, error);
        if (!_results.TryAdd(replay.SourceId, match)) throw new InvalidDataException("日志重复入批");
        if (error is not null) return;

        using var file = new FileStream(Shard(replay.SourceId), FileMode.CreateNew, FileAccess.Write, FileShare.None);
        foreach (var sample in result.Samples)
        {
            file.Write(CanonicalJson.Encode(JsonSerializer.SerializeToElement(sample, Json)));
            file.WriteByte((byte)'\n');
        }
    }

    private string Shard(string source) => Path.Combine(_stage, CanonicalJson.Sha256Utf8(source)[7..] + ".part");

    private static string? Validate(TrainingDatasetMatchResult result, PreparedReplayMatch prepared,
        AdaptedMatchLog log, TrainingDatasetLineage lineage)
    {
        if (result.Quarantine is not null) return result.Quarantine.ReasonCode;
        if (result.MatchId != lineage.MatchId || !Eligible(log.Header.Configuration)) return "invalid_source";
        var players = log.Events[0].Payload.GetProperty("players");
        var names = players.EnumerateArray().Select(p => Field(p, "accountName")).ToArray();
        if (names.Any(string.IsNullOrWhiteSpace) || string.Equals(names[0], names[1], StringComparison.OrdinalIgnoreCase))
            return "invalid_players";

        var actions = prepared.Tape.Actions.Where(a => a.Source == ReplayActionSource.Player
            && LegalActionSpace.IsPolicyAction(a.Action)).ToArray();
        if (actions.Length == 0) return "no_player_decisions";
        var contexts = log.Events.Where(e => e.Kind == "training_decision_context"
            && Field(e.Payload, "source") == "player").ToArray();
        if (actions.Length != result.Samples.Count || contexts.Length != actions.Length)
            return "incomplete_decisions";

        var events = log.Events.ToDictionary(e => e.Seq);
        var accounts = names.Select(n => n!).ToHashSet(StringComparer.Ordinal);
        for (var i = 0; i < actions.Length; i++)
        {
            var a = actions[i];
            var sample = result.Samples[i];
            var legal = sample.LegalActions;
            var taken = sample.ActionTaken;
            var observation = sample.Observation;
            if (sample.Schema != TrainingDatasetExporter.SampleSchema
                || sample.Lineage != (lineage with { ActionOrderSeq = a.OrderSeq })
                || sample.Split != TrainingDatasetSplitPlanner.Assign(lineage.GroupKey)
                || legal.ActorSeat != a.ActorSeat || !LegalActionService.IsConsistentTrainingSet(legal)
                || taken.Action != a.Action || !LegalActionService.TryCanonicalize(a.Action, a.Data, out var data, out _)
                || CanonicalJson.Hash(data) != CanonicalJson.Hash(taken.Data)
                || !LegalActionService.Contains(legal, a.Action, data, out var id, out _) || id != taken.ActionId)
                return "action_mismatch";

            if (observation.Schema != TrainingObservationBuilder.Schema
                || observation.StableHash != CanonicalJson.Hash(observation.Payload)
                || observation.Payload.GetProperty("opponent").GetProperty("hand").ValueKind != JsonValueKind.Null
                || !TrainingObservationPrivacyScanner.ScanPayload(
                    JsonSerializer.SerializeToElement(sample, Json), accounts).Safe)
                return "invalid_observation";

            var ctx = contexts[i];
            var p = ctx.Payload;
            if (!events.TryGetValue(a.SourceSeq, out var accepted) || accepted.Kind != "player_action_accepted"
                || accepted.Seq >= ctx.Seq || ctx.Actor != a.ActorSeat
                || Field(p, "requestId") is not { Length: > 0 } requestId
                || requestId != Field(accepted.Payload, "requestId")
                || Field(p, "schema") != "grandumi.training_decision_context.v1"
                || Field(p, "action") != a.Action || Field(p, "actionId") != id
                || Field(p, "legalSetHash") != legal.StableHash || Field(p, "actionSpaceHash") != legal.ActionSpaceHash
                || !p.TryGetProperty("trainingLabelEligible", out var flag) || flag.ValueKind != JsonValueKind.True
                || !p.TryGetProperty("observationTick", out var tick) || tick.ValueKind != JsonValueKind.Number
                || !tick.TryGetInt32(out var liveTick) || liveTick < 0)
                return "decision_context_mismatch";

            // 现场推送次数与离线重放可能不同。只替换这个计数，其他字段必须逐字节命中现场摘要。
            var live = JsonSerializer.SerializeToNode(observation.Payload)!.AsObject();
            live["tick"] = liveTick;
            if (CanonicalJson.Hash(JsonSerializer.SerializeToElement(live)) != Field(p, "observationHash"))
                return "observation_mismatch";
        }
        return null;
    }

    private static string? Field(JsonElement payload, string name)
        => payload.TryGetProperty(name, out var field) && field.ValueKind == JsonValueKind.String
            ? field.GetString() : null;

    internal static async Task<int> RunAsync(string logs, ReplayArtifactArchiveCatalog archives, string? dotnet,
        ReplayCoverageExecutionOptions options, string output, bool verify, CancellationToken cancellationToken)
    {
        var target = Path.TrimEndingDirectorySeparator(HumanTrainingGate.ValidateOutputPath(output));
        ReplayCoverageAudit.EnsureOutputOutsideArchive(archives.ArchiveRoot, target);
        ReplayCoverageAudit.RejectLinkedAncestors(target, "数据集目录");
        var relative = Path.GetRelativePath(logs, target);
        if (Directory.Exists(logs) && !Path.IsPathRooted(relative)
            && relative.Split(Path.DirectorySeparatorChar)[0] != "..")
            throw new ArgumentException("数据集目录须位于原始日志目录之外");
        if (verify ? !Directory.Exists(target) : Path.Exists(target))
            throw new ArgumentException(verify ? "待验证的数据集不存在" : "导出需要全新目录，禁止覆盖已有数据");
        var stage = target + ".partial-" + Guid.NewGuid().ToString("N");
        if (OperatingSystem.IsWindows()) Directory.CreateDirectory(stage);
        else Directory.CreateDirectory(stage, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        try
        {
            var dataset = new HumanDataset(stage);
            var coverage = await ReplayCoverageAudit.GenerateAndExecuteAsync(logs, archives, dotnet, options,
                cancellationToken, dataset);
            var count = dataset.Finish(coverage, cancellationToken);
            if (count == 0)
            {
                Console.Error.WriteLine("没有可验证的真人样本，未发布数据集。");
                return HumanTrainingCommand.NoGoExitCode;
            }
            cancellationToken.ThrowIfCancellationRequested();
            if (verify)
            {
                if (!Directory.EnumerateFileSystemEntries(target).Select(Path.GetFileName).Order(StringComparer.Ordinal)
                    .SequenceEqual(new[] { Manifest, Samples }, StringComparer.Ordinal))
                    throw new InvalidDataException("数据集目录文件清单不一致");
                foreach (var name in new[] { Manifest, Samples })
                    if (File.GetAttributes(Path.Combine(target, name)).HasFlag(FileAttributes.ReparsePoint)
                        || Digest(Path.Combine(target, name)) != Digest(Path.Combine(stage, name)))
                        throw new InvalidDataException($"数据集与独立重放不一致：{name}");
                Console.WriteLine("真人数据复验通过，清单与样本均一致。");
            }
            else
            {
                Directory.Move(stage, target);
                Console.WriteLine("真人数据集导出完成，未训练或发布模型。");
            }
            return 0;
        }
        finally
        {
            if (Directory.Exists(stage)) Directory.Delete(stage, recursive: true);
        }
    }

    private int Finish(ReplayCoverageReport coverage, CancellationToken cancellationToken)
    {
        var reasons = new SortedDictionary<string, int>(StringComparer.Ordinal);
        var accepted = new List<Match>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var conflicts = _results.Values.GroupBy(m => m.Key)
            .Where(g => g.Select(m => m.SourceHash).Distinct().Count() > 1).Select(g => g.Key).ToHashSet();
        var path = Path.Combine(_stage, Samples);
        using (var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
        {
            foreach (var entry in coverage.Entries.OrderBy(e => e.SourceId, StringComparer.Ordinal))
            {
                cancellationToken.ThrowIfCancellationRequested();
                _results.TryGetValue(entry.SourceId, out var match);
                var reason = entry.Status != ReplayCoverageStatus.ReplayVerified ? entry.Status
                    : match is null ? "unsupported_source_or_archive"
                    : conflicts.Contains(match.Key) ? "conflicting_match"
                    : match.Rejection ?? (!seen.Add(match.Key) ? "duplicate_match" : null);
                if (reason is null)
                {
                    using var part = File.OpenRead(Shard(entry.SourceId));
                    part.CopyTo(stream);
                    accepted.Add(match!);
                }
                else reasons[reason] = reasons.GetValueOrDefault(reason) + 1;
                if (match is { Rejection: null }) File.Delete(Shard(entry.SourceId));
            }
            stream.Flush(true);
        }
        var count = accepted.Sum(m => (long)m.Count);
        Console.WriteLine($"日志 {coverage.TotalFiles}，通过 {accepted.Count} 局，样本 {count}，排除原因 {JsonSerializer.Serialize(reasons)}");
        if (count == 0) return 0;
        var manifest = JsonSerializer.SerializeToElement(new
        {
            schema = "grandumi.human_dataset.v1",
            evidence = HumanTrainingGate.RequiredDecisionEvidenceSchema,
            coverage.ReportHash, coverage.ArchiveCatalogHash, coverage.TotalFiles,
            actionSpaceHash = LegalActionSpace.ActionSpaceHash,
            sampleSchema = TrainingDatasetExporter.SampleSchema, observationSchema = TrainingObservationBuilder.Schema,
            matches = accepted, excluded = reasons, sampleCount = count, samplesSha256 = Digest(path),
            humanModelTrained = false, productionEligible = false,
        }, Json);
        File.WriteAllBytes(Path.Combine(_stage, Manifest), CanonicalJson.Encode(manifest));
        return accepted.Count;
    }

    private static string Digest(string file)
    {
        using var input = File.OpenRead(file);
        return "sha256:" + Convert.ToHexStringLower(SHA256.HashData(input));
    }
}
