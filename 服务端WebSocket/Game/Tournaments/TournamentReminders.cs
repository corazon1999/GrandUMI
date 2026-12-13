using GrandUMI.Persistence;

namespace GrandUMI.Game.Tournaments;

internal sealed record TournamentReminder(string TournamentId, long Revision, string Account, string EventKey,
    string Message, long ExpiresAt)
{
    internal static IEnumerable<TournamentReminder> Due(Tournament t, long now)
    {
        if (t.Status == "approved" && now >= t.RegistrationOpensAt && now >= t.StartsAt - 900_000 && now < t.StartsAt - 300_000)
        {
            foreach (var entrant in t.Entrants.Where(e => !e.CheckedIn && e.Status is "registered" or "waitlist"))
                yield return new(t.Id, t.Revision, entrant.Account, $"checkin:{t.StartsAt}",
                    "请尽快签到。计划开赛前 5 分钟将释放未签到的正式名额，已签到候补按顺序递补。", t.StartsAt - 300_000);
        }
        if (t.Status is not ("swiss" or "cut") || t.CurrentRound is not { Status: "live" } round ||
            now < round.PublishedAt || now >= round.PublishedAt + 300_000) yield break;
        var active = t.Entrants.Where(e => e.Status == "active").Select(e => e.Account).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var table in round.Tables.Where(m => m.Status == "waiting" && !m.Confirmed && m.Player0 != null && m.Player1 != null))
        {
            TournamentReminder Seat(string account) => new(t.Id, t.Revision, account, $"seat:{table.Id}",
                $"第 {round.Number} 轮 · 第 {table.Number} 桌已公布，请在公布后 5 分钟内落座。", round.PublishedAt + 300_000);
            if (!table.Seated0 && active.Contains(table.Player0!)) yield return Seat(table.Player0!);
            if (!table.Seated1 && active.Contains(table.Player1!)) yield return Seat(table.Player1!);
        }
    }
}

internal sealed class TournamentReminders(
    TournamentStore store, Func<string, bool> online, Action<TournamentReminder, string> notify,
    Func<string, TournamentMailContact?> contact, Func<string, TournamentReminder, CancellationToken, Task>? sendMail,
    Func<long> clock)
{
    internal void DispatchOnline(Tournament t, CancellationToken cancellation)
    {
        var now = clock();
        var due = TournamentReminder.Due(t, now).ToArray();
        if (due.Length == 0) return;
        var skipped = store.UnavailableReminders(t.Id, now);
        foreach (var notice in due)
        {
            cancellation.ThrowIfCancellationRequested();
            if (skipped.Contains((notice.Account.ToUpperInvariant(), notice.EventKey, "online")) ||
                !online(notice.Account) || !store.ClaimReminder(notice, null, clock())) continue;
            notify(notice, t.Name);
            store.CompleteReminder(notice, null);
        }
    }

    internal async Task DispatchMailAsync(Tournament t, CancellationToken cancellation)
    {
        if (sendMail is null) return;
        var now = clock();
        var due = TournamentReminder.Due(t, now).ToArray();
        if (due.Length == 0) return;
        var subscriptions = store.ReadEventSubscriptions(t.Id);
        if (subscriptions.Count == 0) return;
        var skipped = store.UnavailableReminders(t.Id, now);
        var pending = due.Where(n => subscriptions.ContainsKey(n.Account) &&
            !skipped.Contains((n.Account.ToUpperInvariant(), n.EventKey, "email")));
        await Parallel.ForEachAsync(pending, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = cancellation },
            async (notice, token) =>
            {
                try
                {
                    var target = contact(notice.Account);
                    if (target is null || target.Fingerprint != subscriptions[notice.Account] ||
                        !store.ClaimReminder(notice, target.Fingerprint, clock())) return;
                    using var limit = CancellationTokenSource.CreateLinkedTokenSource(token);
                    limit.CancelAfter(TimeSpan.FromSeconds(10));
                    await sendMail(target.Address, notice, limit.Token);
                    store.CompleteReminder(notice, target.Fingerprint);
                }
                catch (Exception ex) when (!token.IsCancellationRequested)
                {
                    // 不打印地址、账号或邮件服务返回的原始内容。未完成的领取会在有效期内有限重试。
                    Console.Error.WriteLine($"[赛事] 提醒投递未完成，错误类型 {ex.GetType().Name}。");
                }
            });
    }
}
