using System.Text.Json;
using Microsoft.Extensions.Hosting;

namespace GrandUMI.Effects.Rules;

/// <summary>本机运维通过私有数据目录提交切换请求，与管理员面板共用同一个版本校验入口。</summary>
internal sealed class CardContentActivationService : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var control = Path.Combine(CardContentReleases.Root, "control");
        Directory.CreateDirectory(control);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            foreach (var request in Directory.EnumerateFiles(control, "*.request"))
            {
                var receipt = Path.ChangeExtension(request, ".result");
                if (!Guid.TryParseExact(Path.GetFileNameWithoutExtension(request), "N", out _)) continue;
                try
                {
                    if (!File.Exists(receipt))
                    {
                        using var document = JsonDocument.Parse(await File.ReadAllBytesAsync(request, stoppingToken));
                        var id = document.RootElement.GetProperty("id").GetString();
                        var expected = document.RootElement.GetProperty("expected").GetString();
                        if (string.IsNullOrEmpty(id) || string.IsNullOrEmpty(expected)) throw new InvalidDataException("缺少内容版本");
                        CardContentReleases.Activate(id, expected);
                        WriteReceipt(receipt, true, id);
                    }
                    File.Delete(request);
                }
                catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
                {
                    Console.Error.WriteLine($"[本机卡牌发布] {Path.GetFileName(request)}：{ex.Message}");
                    try { WriteReceipt(receipt, false, ex.Message); File.Delete(request); }
                    catch (IOException error) { Console.Error.WriteLine($"[发布回执] {error.Message}"); }
                }
            }
        }
    }

    private static void WriteReceipt(string path, bool ok, string detail)
    {
        File.WriteAllText(path + ".next", JsonSerializer.Serialize(new { ok, detail }));
        File.Move(path + ".next", path, true);
    }
}
