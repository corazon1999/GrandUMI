using System.Text.Json;
using GrandUMI.Cards;
using GrandUMI.Effects.Rules;

namespace GrandUMI.Game.Validation;

internal sealed class MatchEnvironmentDeckException()
    : InvalidOperationException("匹配环境已更新，请核对卡组后重新匹配。");

internal sealed record MatchEnvironment(string Name, string[] AllowedSets, string[] BannedCards)
{
    internal string? RejectDeck(string deck, CardRuleset rules)
    {
        if (AllowedSets.Length == 0 && BannedCards.Length == 0) return null;
        foreach (var number in deck.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (BannedCards.Contains(number, StringComparer.OrdinalIgnoreCase))
                return $"「{Name}」禁用 {number}。";
            if (AllowedSets.Length != 0 && rules.FindCard(number) is { } card &&
                !AllowedSets.Contains(card.SetCode, StringComparer.OrdinalIgnoreCase))
                return $"「{Name}」未开放 {card.SetCode} 卡集（{number}）。";
        }
        return null;
    }
}

internal sealed record MatchEnvironmentSnapshot(long Revision, IReadOnlyDictionary<string, MatchEnvironment> Queues)
{
    internal MatchEnvironment? For(MatchKind kind) => kind switch
    {
        MatchKind.Ranked => Queues["ranked"],
        MatchKind.RankedWild => Queues["rankedWild"],
        MatchKind.CasualStandard => Queues["casualStandard"],
        MatchKind.CasualWild => Queues["casual"],
        _ => null,
    };
}

internal sealed class MatchEnvironmentStore
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    internal static MatchEnvironmentStore Shared { get; private set; } = new(null);

    private readonly string? _path;
    private MatchEnvironmentSnapshot _snapshot;

    internal MatchEnvironmentStore(string? path)
    {
        _path = path;
        var defaults = new MatchEnvironmentSnapshot(0, new Dictionary<string, MatchEnvironment>(StringComparer.Ordinal)
        {
            ["ranked"] = new("标准排位", [], []),
            ["rankedWild"] = new("超限排位", [], []),
            ["casualStandard"] = new("标准休闲", [], []),
            ["casual"] = new("超限休闲", [], []),
        });
        if (path is null || !File.Exists(path))
        {
            _snapshot = defaults;
            return;
        }
        var saved = JsonSerializer.Deserialize<MatchEnvironmentSnapshot>(File.ReadAllBytes(path), JsonOptions);
        if (saved is null || saved.Revision < 0 || saved.Queues?.Count != defaults.Queues.Count ||
            defaults.Queues.Keys.Any(queue => !saved.Queues.TryGetValue(queue, out var environment) ||
                environment is null || !ValidName(environment.Name) ||
                environment.AllowedSets is null || environment.BannedCards is null))
            throw new InvalidDataException("已发布的匹配环境配置无法读取。");
        _snapshot = saved;
    }

    internal static void Initialize(string path) => Shared = new(path);
    internal MatchEnvironmentSnapshot Current => Volatile.Read(ref _snapshot);

    internal static string[] AvailableSets(CardRuleset rules) =>
        CardDatabase.SetCodes.Concat(rules.Catalog.Values.Select(card => card.Info.SetCode))
            .Distinct(StringComparer.OrdinalIgnoreCase).Order(StringComparer.Ordinal).ToArray();

    internal static MatchEnvironment Validate(string? name, string[]? sets, string[]? bans, CardRuleset rules)
    {
        name = name?.Trim();
        if (!ValidName(name)) throw new ArgumentException("环境名称须为 1 至 32 个字符。");
        var knownSets = AvailableSets(rules).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var allowedSets = Normalize(sets, 128, "可用卡集", knownSets.Contains);
        var bannedCards = Normalize(bans, 300, "额外禁卡", number => rules.FindCard(number) is not null);
        return new MatchEnvironment(name!, allowedSets, bannedCards);
    }

    private static bool ValidName(string? name) =>
        name is { Length: > 0 and <= 32 } && !string.IsNullOrWhiteSpace(name) && !name.Any(char.IsControl);

    private static string[] Normalize(string[]? values, int limit, string label, Func<string, bool> exists)
    {
        if (values is null || values.Length > limit) throw new ArgumentException($"{label}最多可配置 {limit} 项。");
        var result = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var input in values)
        {
            var value = input?.Trim().ToUpperInvariant();
            if (value is not { Length: > 0 and <= 32 } || !exists(value))
                throw new ArgumentException($"{label}含有无法识别的编号：{input}。");
            result.Add(value);
        }
        return result.ToArray();
    }

    // 仅在 WebSocketBridge 的匹配队列锁内写入，读取方始终获得完整的一版。
    internal MatchEnvironmentSnapshot Publish(string queue, MatchEnvironment environment)
    {
        var current = Current;
        var queues = new Dictionary<string, MatchEnvironment>(current.Queues, StringComparer.Ordinal)
        {
            [queue] = environment,
        };
        var next = new MatchEnvironmentSnapshot(checked(current.Revision + 1), queues);
        if (_path is { } path)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path))!);
            var temporary = path + ".next";
            try
            {
                using (var stream = new FileStream(temporary, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    JsonSerializer.Serialize(stream, next, JsonOptions);
                    stream.Flush(flushToDisk: true);
                }
                File.Move(temporary, path, overwrite: true);
            }
            catch
            {
                if (File.Exists(temporary)) File.Delete(temporary);
                throw;
            }
        }
        Volatile.Write(ref _snapshot, next);
        return next;
    }
}
