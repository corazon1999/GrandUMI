using System.Text.Json;

namespace GrandUMI.Game;

internal sealed record LeaderIntroQuoteSnapshot(long Revision, IReadOnlyDictionary<string, string> Quotes);

internal sealed class LeaderIntroQuoteStore
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly Defaults DefaultQuotes = ReadDefaults();
    internal const int MaximumLength = 120;
    internal static LeaderIntroQuoteStore Shared { get; private set; } = new(null);

    private readonly string? _path;
    private LeaderIntroQuoteSnapshot _snapshot;

    internal LeaderIntroQuoteStore(string? path)
    {
        _path = path;
        _snapshot = new(0, new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase));
        if (path is null || !File.Exists(path)) return;
        var saved = JsonSerializer.Deserialize<LeaderIntroQuoteSnapshot>(File.ReadAllBytes(path), JsonOptions);
        if (saved is null || saved.Revision < 0 || saved.Quotes is null ||
            saved.Quotes.Any(item => string.IsNullOrWhiteSpace(item.Key) || Normalize(item.Value) is null))
            throw new InvalidDataException("已发布的领航出场台词无法读取。");
        _snapshot = new(saved.Revision, new Dictionary<string, string>(saved.Quotes, StringComparer.OrdinalIgnoreCase));
    }

    internal static void Initialize(string path) => Shared = new(path);
    internal LeaderIntroQuoteSnapshot Current => Volatile.Read(ref _snapshot);

    internal static string DefaultFor(string number, string name) =>
        DefaultQuotes.ByNumber.GetValueOrDefault(number) ?? DefaultQuotes.ByName.GetValueOrDefault(name) ?? DefaultQuotes.Fallback;

    internal static string? Normalize(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var quote = text.Trim();
        if (quote.Length > MaximumLength || quote.Any(char.IsControl))
            throw new ArgumentException($"台词须为单行文字，最多 {MaximumLength} 个字符。");
        return quote;
    }

    // 发布入口持有专用锁，先保存配置再替换内存快照。
    internal LeaderIntroQuoteSnapshot Publish(string number, string? quote)
    {
        var current = Current;
        var quotes = new Dictionary<string, string>(current.Quotes, StringComparer.OrdinalIgnoreCase);
        if (quote is null) quotes.Remove(number);
        else quotes[number] = quote;
        var next = new LeaderIntroQuoteSnapshot(checked(current.Revision + 1), quotes);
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

    private static Defaults ReadDefaults()
    {
        using var stream = typeof(LeaderIntroQuoteStore).Assembly.GetManifestResourceStream("GrandUMI.LeaderIntroQuotes.json")
            ?? throw new InvalidDataException("缺少领航默认台词。");
        return JsonSerializer.Deserialize<Defaults>(stream, JsonOptions)
            ?? throw new InvalidDataException("领航默认台词无法读取。");
    }

    private sealed record Defaults(string Fallback, Dictionary<string, string> ByName, Dictionary<string, string> ByNumber);
}
