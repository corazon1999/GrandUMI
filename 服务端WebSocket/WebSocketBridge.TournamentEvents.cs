using System.Net;
using System.Net.Mail;
using GrandUMI.Effects.Rules;
using GrandUMI.Game.Tournaments;
using GrandUMI.Game.Validation;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    private static object EventRulesForViewer(Tournament t, string actor, bool admin)
    {
        var r = t.EventRules;
        return new
        {
            r.RequiresCode, r.BannedLeaders, r.AllowedLeaders, r.HideLeaders, r.AutoStart,
            startFailure = r.StartFailure is null || TournamentStore.CanHost(t, actor, admin)
                ? r.StartFailure : "定时开赛未成功，请等待主办方处理。",
        };
    }

    internal static void ValidateTournamentStartDecks(Tournament current)
    {
        CardContentRelease? content = null;
        foreach (var member in current.Entrants.Where(e => e.CheckedIn && e.Status is "registered" or "waitlist")
            .OrderBy(e => e.Order).Take(current.Capacity))
        {
            var result = DeckValidator.Validate(member.DeckRaw,
                current.Format == "standard" ? DeckValidator.FormatStandard : DeckValidator.FormatPublicUnrestricted,
                DateTime.UtcNow, (content ??= TournamentContent(current)).Rules);
            if (!result.Ok)
                throw new InvalidOperationException(current.EventRules.HideLeaders
                    ? "有选手的锁定卡组未通过赛前复核，请主办方核查。"
                    : $"{member.Name}的卡组不符合本场规则：{result.Reason}");
        }
    }

    internal static void ProcessScheduledStart(TournamentStore store, Tournament snapshot, long now)
    {
        var changed = store.TryScheduledStart(snapshot, now, ValidateTournamentStartDecks);
        if (changed is null) return;
        if (changed.EventRules.StartFailure is null)
        {
            SendTournamentNotice(changed, "openRound");
            return;
        }
        foreach (var account in changed.Managers.Append(changed.Owner).Distinct(StringComparer.OrdinalIgnoreCase))
            if (FindTournamentSession(account) is { } target)
                SendTournamentWire(target.SessionId, new { proto = "MsgTournamentNotice", tournamentId = changed.Id,
                    logStr = $"【{changed.Name}】定时开赛未成功，请核查后手动开赛或改期。{changed.EventRules.StartFailure}" });
    }

    // 数据库里只保存授权时的地址指纹，不允许客户端提交收件人、邮件正文或跳转目标。
    private static InternationalAuthOptions? EventMailOptions()
    {
        if (Environment.GetEnvironmentVariable("GRANDUMI_TOURNAMENT_MAIL_ENABLED") != "1") return null;
        return InternationalAuthOptions.Read() is { Scope: not null, Smtp: not null, Origin: not null } options ? options : null;
    }

    private static void HandleEventReminders(WsSession session, TournamentStore store, string actor, TournamentCommand request)
    {
        if (!IsCurrentAccountSession(session)) throw new InvalidOperationException("登录状态已变化，请重新登录。");
        bool? enabled = request.Action switch { "enableReminders" => true, "disableReminders" => false, _ => null };
        var options = EventMailOptions();
        var contact = options is null ? null : _accountAuthenticationStore.ReadTournamentMailContact(options.Scope!, actor);
        var subscribed = store.SetEventSubscription(request.Id, actor, contact?.Fingerprint, enabled,
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        SendTournamentWire(session.SessionId, new
        {
            proto = "MsgTournament", request.RequestId, result = true,
            reminders = new { subscribed, available = contact is not null },
        });
    }

    internal static async Task RunEventRemindersAsync(CancellationToken cancellation)
    {
        if (TournamentRuntime.Store is not { } store) return;
        var options = EventMailOptions();
        var reminders = new TournamentReminders(store,
            account => FindTournamentSession(account) is not null,
            (n, name) =>
            {
                if (FindTournamentSession(n.Account) is { } target)
                    SendTournamentWire(target.SessionId, new { proto = "MsgTournamentNotice", tournamentId = n.TournamentId,
                        logStr = $"【{name}】{n.Message}" });
            },
            account => _accountAuthenticationStore.ReadTournamentMailContact(options!.Scope!, account),
            options is null ? null : (address, n, token) => SendTournamentMailAsync(options, address, n, token),
            () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        // 两条通道分别巡检，邮件暂时不可用时不阻塞其他场次的在线提醒。
        var online = PollAsync((t, token) => { reminders.DispatchOnline(t, token); return Task.CompletedTask; });
        await Task.WhenAll(online, options is null ? Task.CompletedTask : PollAsync(reminders.DispatchMailAsync));

        async Task PollAsync(Func<Tournament, CancellationToken, Task> dispatch)
        {
            using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
            while (await timer.WaitForNextTickAsync(cancellation))
            {
                try
                {
                    foreach (var t in store.ReadOpen()) await dispatch(t, cancellation);
                }
                catch (Exception ex) when (!cancellation.IsCancellationRequested)
                {
                    Console.Error.WriteLine($"[赛事] 提醒巡检未完成，稍后重试。错误类型 {ex.GetType().Name}。");
                }
            }
        }
    }

    private static async Task SendTournamentMailAsync(InternationalAuthOptions options, string address, TournamentReminder notice,
        CancellationToken cancellation)
    {
        var config = options.Smtp!;
        var link = new Uri(options.Origin!, "/home?view=tournaments&tournament=" + Uri.EscapeDataString(notice.TournamentId));
        using var message = new MailMessage(config.From, address, "GrandUMI 赛事提醒",
            $"{notice.Message}\n\n查看本场赛事或在报名页关闭邮件提醒\n{link}");
        using var smtp = new SmtpClient(config.Host, config.Port)
        {
            Credentials = new NetworkCredential(config.Username, config.Password),
            EnableSsl = true,
        };
        await smtp.SendMailAsync(message, cancellation);
    }
}
