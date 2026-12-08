using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using GrandUMI.Training;

namespace GrandUMI.Effects.Rules;

internal sealed record CardContentRelease(string Id, CardRuleset Rules, string Art, string Description, string[] ChangedCards);

/// <summary>建局时一次性获取规则和图集。激活只替换新局指针。</summary>
internal static class CardContentReleases
{
    private sealed record Manifest(int Schema, string ArtifactId, string Art, string Description, string[] ChangedCards);
    private static readonly object Gate = new();
    private static readonly Dictionary<string, CardContentRelease> Releases = new(StringComparer.Ordinal);
    private static readonly HashSet<string> IncompatibleTournamentReleases = new(StringComparer.Ordinal);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static CardContentRelease? _published;
    private static CardContentRelease? _baseline;
    private static string? _archives;
    internal static string Root { get; private set; } = "";
    internal static string PublicRoot => Path.Combine(Root, "public");
    public static CardContentRelease? Published => Volatile.Read(ref _published);
    private static string Pointer => Path.Combine(Root, "active-" + CardRulesetManager.BuiltIn.Id);

    private static CardContentRelease Legacy(CardRuleset rules) =>
        new(rules.Id, rules, "builtin", rules.Description, rules.ChangedCards.ToArray());

    public static CardContentRelease ForNewRoom(CardRuleset? required)
    {
        var current = Published;
        return current is not null && (required is null || required == current.Rules)
            ? current : Legacy(required ?? CardRulesetManager.Current);
    }

    public static void Configure(string root, string? archiveRoot)
    {
        lock (Gate)
        {
            Root = root;
            _archives = archiveRoot;
            _baseline = Legacy(CardRulesetManager.Current);
            IncompatibleTournamentReleases.Clear();
            Directory.CreateDirectory(Path.Combine(root, "releases"));
            Directory.CreateDirectory(PublicRoot);
            Releases[_baseline.Id] = _baseline;
            Volatile.Write(ref _published, File.Exists(Pointer) ? Get(File.ReadAllText(Pointer).Trim()) : _baseline);
        }
    }

    internal static bool IsHash(string? value) => value is { Length: 64 } && value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');
    private static string Digest(byte[] bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes));

    internal static bool TryGetCatalog(string id, out JsonElement[] rows)
    {
        lock (Gate)
        {
            rows = [];
            if (!Releases.TryGetValue(id, out var release)) return false;
            rows = release.Rules.Catalog.Values.Select(entry => entry.Row).ToArray();
            return true;
        }
    }

    public static CardContentRelease Get(string id)
    {
        lock (Gate) return Load(id, allowUnavailable: false)!;
    }

    internal static CardContentRelease ForTournament(string rulesetId, string rulesetHash, string contentRelease)
    {
        var id = string.IsNullOrEmpty(contentRelease) ? rulesetId : contentRelease;
        lock (Gate)
        {
            var locked = string.IsNullOrEmpty(id) ? null : Load(id, allowUnavailable: true);
            if (locked is not null)
            {
                if (locked.Rules.ManifestHash == rulesetHash) return locked;
                if (IsPublishedRelease(id)) throw new InvalidOperationException("赛事锁定的规则摘要不一致，请裁判处理。");
            }

            // 后端维护后使用本次部署的基线开新桌。同一部署上的热更新不会改变旧赛事的回退目标。
            return _baseline ?? Legacy(CardRulesetManager.BuiltIn);
        }
    }

    private static bool IsPublishedRelease(string id) => id.StartsWith("cc-", StringComparison.Ordinal) && IsHash(id[3..]);

    private static CardContentRelease? Load(string id, bool allowUnavailable)
    {
        if (Releases.TryGetValue(id, out var known)) return known;
        if (!IsPublishedRelease(id))
        {
            var registered = allowUnavailable ? CardRulesetManager.FindRegistered(id) : CardRulesetManager.GetRequired(id);
            return registered is null ? null : Legacy(registered);
        }

        if (allowUnavailable && IncompatibleTournamentReleases.Contains(id)) return null;
        var path = Path.Combine(Root, "releases", id + ".json");
        byte[] bytes;
        try { bytes = File.ReadAllBytes(path); }
        catch (IOException ex) when (allowUnavailable && (ex is FileNotFoundException or DirectoryNotFoundException)) { return null; }
        if (Digest(bytes) != id[3..]) throw new InvalidDataException("卡牌内容版本与文件摘要不一致");
        var manifest = JsonSerializer.Deserialize<Manifest>(bytes, Json) ?? throw new InvalidDataException("卡牌内容清单为空");
        if (manifest.Schema != 1 || manifest.ChangedCards is null || string.IsNullOrWhiteSpace(manifest.Description))
            throw new InvalidDataException("卡牌内容清单字段不完整");
        var rules = _baseline!.Rules;
        var host = ReplayRuntimeIdentityProvider.For(rules);
        if (host.EngineArtifactId != manifest.ArtifactId)
        {
            const string prefix = "grandumi-runtime-";
            if (manifest.ArtifactId is null || !manifest.ArtifactId.StartsWith(prefix, StringComparison.Ordinal)
                || !IsHash(manifest.ArtifactId[prefix.Length..])) throw new InvalidDataException("规则归档标识无效");
            var archivePath = _archives is null ? null : Path.Combine(_archives, manifest.ArtifactId);
            if (allowUnavailable && (archivePath is null || !Directory.Exists(archivePath))) return null;
            if (archivePath is null) throw new InvalidDataException("规则归档标识无效");
            var archive = ReplayArtifactArchive.Verify(archivePath);
            var identity = archive.Manifest.RuntimeIdentity;
            if (identity.BinarySha256 != host.BinarySha256 || identity.EngineCommit != host.EngineCommit
                || identity.CardDbContentHash != host.CardDbContentHash)
            {
                if (!allowUnavailable) throw new InvalidDataException("规则归档与当前引擎或卡库不兼容");
                IncompatibleTournamentReleases.Add(id);
                return null;
            }
            rules = CardRulesetManager.ImportArchived(Path.Combine(archive.ArchiveDirectory, archive.Manifest.Content.RulesRoot),
                identity.RulesVersion, identity.RulesetManifestHash);
            if (ReplayRuntimeIdentityProvider.For(rules) != identity) throw new InvalidDataException("归档运行身份不一致");
        }
        if (manifest.Art != "builtin") VerifyArt(manifest.Art);
        return Releases[id] = new(id, rules, manifest.Art, manifest.Description, manifest.ChangedCards);
    }

    private static void VerifyArt(string id)
    {
        if (!IsHash(id)) throw new InvalidDataException("图集摘要格式无效");
        var bytes = File.ReadAllBytes(Path.Combine(PublicRoot, id + ".json"));
        if (Digest(bytes) != id) throw new InvalidDataException("图集文件摘要不一致");
        var cards = JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(bytes)
            ?? throw new InvalidDataException("图集为空");
        foreach (var (source, variants) in cards)
        {
            if (!Regex.IsMatch(source, @"^/cards/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+\.(png|jpg|jpeg)$")
                || !variants.Keys.ToHashSet().SetEquals(["thumb", "display", "192", "256", "384", "original"]))
                throw new InvalidDataException($"卡图规格或路径无效 {source}");
            foreach (var (kind, file) in variants)
            {
                var ext = kind is "192" or "256" or "384" ? ".avif" : ".webp";
                if (!file.EndsWith(ext, StringComparison.Ordinal) || !IsHash(file[..^ext.Length])) throw new InvalidDataException("卡图文件名无效");
                using var stream = File.OpenRead(Path.Combine(PublicRoot, file));
                if (Convert.ToHexStringLower(SHA256.HashData(stream)) != file[..^ext.Length]) throw new InvalidDataException($"卡图摘要不一致 {source}");
            }
        }
    }

    public static RulesetActivationResult Activate(string id, string? expected = null)
    {
        lock (Gate)
        {
            var previous = Published!;
            if (previous.Id == id) return new(id, id, previous.Description, previous.ChangedCards);
            if (!string.IsNullOrEmpty(expected) && previous.Id != expected) throw new InvalidOperationException("活动版本已变化，请刷新后再切换");
            var target = Get(id);
            if (!Releases.ContainsKey(id)) throw new InvalidOperationException("请先将规则版本登记为可恢复的卡牌内容包");
            File.WriteAllText(Pointer + ".next", target.Id);
            File.Move(Pointer + ".next", Pointer, true);
            Volatile.Write(ref _published, target);
            Console.WriteLine($"[卡牌内容] {previous.Id} -> {target.Id}，卡效 {target.Rules.Id}，图集 {target.Art}");
            return new(previous.Id, target.Id, target.Description, target.ChangedCards);
        }
    }

    public static IReadOnlyList<object> Options()
    {
        lock (Gate)
        {
            var options = new List<CardContentRelease> { _baseline! };
            foreach (var file in Directory.EnumerateFiles(Path.Combine(Root, "releases"), "cc-*.json").Order())
            {
                try { options.Add(Get(Path.GetFileNameWithoutExtension(file))); }
                catch (Exception ex) { Console.Error.WriteLine($"[卡牌内容] 跳过 {Path.GetFileName(file)}：{ex.Message}"); }
            }
            return options.Select(r => (object)new { id = r.Id, rulesetId = r.Rules.Id, art = r.Art, description = r.Description,
                changedCards = r.ChangedCards, active = r.Id == Published!.Id }).ToArray();
        }
    }
}
