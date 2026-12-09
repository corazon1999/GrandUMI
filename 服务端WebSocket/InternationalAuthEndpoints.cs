using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.RateLimiting;
using GrandUMI.Persistence;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.OAuth;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;

namespace GrandUMI;

internal sealed record InternationalAuthOptions(
    string? Scope, Uri? Origin, InternationalSmtpOptions? Smtp, InternationalGoogleOptions? Google)
{
    internal static InternationalAuthOptions Read()
    {
        var scope = Value("SCOPE");
        var originText = Value("ORIGIN");
        if (scope is null || !Uri.TryCreate(originText, UriKind.Absolute, out var origin)
            || origin.Scheme != Uri.UriSchemeHttps || origin.PathAndQuery != "/"
            || origin.UserInfo.Length != 0 || origin.Fragment.Length != 0)
            return new(scope, null, null, null);

        var host = Value("SMTP_HOST");
        var username = Value("SMTP_USERNAME");
        var password = Value("SMTP_PASSWORD");
        var from = Value("SMTP_FROM");
        var portText = Value("SMTP_PORT") ?? "587";
        var smtp = host is not null && username is not null && password is not null
            && AccountAuthenticationStore.NormalizeInternationalEmail(from) is not null
            && int.TryParse(portText, out var port) && port is > 0 and <= 65535
            ? new InternationalSmtpOptions(host, port, username, password, from!)
            : null;
        var id = Value("GOOGLE_CLIENT_ID");
        var secret = Value("GOOGLE_CLIENT_SECRET");
        var google = id is not null && secret is not null ? new InternationalGoogleOptions(id, secret) : null;
        return new(scope, origin, smtp, google);
    }

    private static string? Value(string key)
        => Environment.GetEnvironmentVariable("GRANDUMI_INTL_" + key)?.Trim() is { Length: > 0 } configured
            ? configured : null;
}

internal sealed record InternationalGoogleOptions(string ClientId, string ClientSecret);
internal sealed record InternationalSmtpOptions(string Host, int Port, string Username, string Password, string From);

internal static class InternationalAuthEndpoints
{
    internal const string Prefix = "/backend/auth";
    internal const string GoogleScheme = "GrandUmiGoogle";
    private const string GoogleCookie = "__Host-GrandUMIGoogle";
    private const string GoogleFailed = "/home#google=failed";
    private const string GoogleComplete = "/home#google=complete";
    private static readonly IPNetwork[] CloudflareNetworks =
    [
        // https://www.cloudflare.com/ips/ 列出的边缘地址。仅在 Nginx 覆写代理来源后读取客户端 IP 用于限流。
        IPNetwork.Parse("173.245.48.0/20"), IPNetwork.Parse("103.21.244.0/22"),
        IPNetwork.Parse("103.22.200.0/22"), IPNetwork.Parse("103.31.4.0/22"),
        IPNetwork.Parse("141.101.64.0/18"), IPNetwork.Parse("108.162.192.0/18"),
        IPNetwork.Parse("190.93.240.0/20"), IPNetwork.Parse("188.114.96.0/20"),
        IPNetwork.Parse("197.234.240.0/22"), IPNetwork.Parse("198.41.128.0/17"),
        IPNetwork.Parse("162.158.0.0/15"), IPNetwork.Parse("104.16.0.0/13"),
        IPNetwork.Parse("104.24.0.0/14"), IPNetwork.Parse("172.64.0.0/13"),
        IPNetwork.Parse("131.0.72.0/22"), IPNetwork.Parse("2400:cb00::/32"),
        IPNetwork.Parse("2606:4700::/32"), IPNetwork.Parse("2803:f800::/32"),
        IPNetwork.Parse("2405:b500::/32"), IPNetwork.Parse("2405:8100::/32"),
        IPNetwork.Parse("2a06:98c0::/29"), IPNetwork.Parse("2c0f:f248::/32"),
    ];

    internal static void ConfigureServices(IServiceCollection services, InternationalAuthOptions options, AccountAuthenticationStore accounts)
    {
        services.AddRateLimiter(limits =>
        {
            limits.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            limits.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
                (context.Request.Path == Prefix + "/email/start" || context.Request.Path == Prefix + "/recovery/start")
                && HttpMethods.IsPost(context.Request.Method) && IsSameOrigin(context, options)
                    ? RateLimitPartition.GetFixedWindowLimiter(RateLimitKey(context), _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = 4,
                        Window = TimeSpan.FromMinutes(15),
                        QueueLimit = 0,
                    })
                    : RateLimitPartition.GetNoLimiter("其他请求"));
            limits.AddPolicy("international-auth", context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    RateLimitKey(context),
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = 20,
                        Window = TimeSpan.FromMinutes(5),
                        QueueLimit = 0,
                    }));
            limits.AddPolicy("international-email", context =>
                !IsSameOrigin(context, options) ? RateLimitPartition.GetNoLimiter("不可注册")
                : RateLimitPartition.GetFixedWindowLimiter("验证邮件", _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = 40,
                    Window = TimeSpan.FromHours(1),
                    QueueLimit = 0,
                }));
        });

        if (options.Google is not { } google) return;
        // 回调交由框架校验 state、关联 Cookie 和 PKCE；通过后只签发一次性站内票据。
        services.AddAuthentication()
            .AddCookie("GrandUmiGoogleCallback")
            .AddOAuth(GoogleScheme, oauth =>
            {
                oauth.SignInScheme = "GrandUmiGoogleCallback";
                oauth.CallbackPath = Prefix + "/google/callback";
                oauth.ClientId = google.ClientId;
                oauth.ClientSecret = google.ClientSecret;
                oauth.AuthorizationEndpoint = "https://accounts.google.com/o/oauth2/v2/auth";
                oauth.TokenEndpoint = "https://oauth2.googleapis.com/token";
                oauth.UserInformationEndpoint = "https://openidconnect.googleapis.com/v1/userinfo";
                oauth.Scope.Add("openid");
                oauth.Scope.Add("email");
                oauth.UsePkce = true;
                oauth.BackchannelTimeout = TimeSpan.FromSeconds(15);
                oauth.RemoteAuthenticationTimeout = TimeSpan.FromMinutes(5);
                oauth.Events.OnCreatingTicket = ReadGoogleProfileAsync;
                oauth.Events.OnTicketReceived = context =>
                {
                    try
                    {
                        var principal = context.Principal!;
                        var subject = principal.FindFirstValue(ClaimTypes.NameIdentifier)!;
                        var ticket = accounts.CreateGoogleSignInTicket(options.Scope!, subject);
                        context.Response.Cookies.Append(GoogleCookie, ticket, GoogleCookieOptions());
                        context.Response.Redirect(GoogleComplete);
                    }
                    catch (PlayerDataValidationException)
                    {
                        context.Response.Redirect(GoogleFailed);
                    }
                    catch (SqliteException error)
                    {
                        Console.Error.WriteLine($"[海外登录] Google 票据写入失败，数据库错误 {error.SqliteErrorCode}。");
                        context.Response.Redirect(GoogleFailed);
                    }
                    context.HandleResponse();
                    return Task.CompletedTask;
                };
                oauth.Events.OnRemoteFailure = context =>
                {
                    context.Response.Redirect(GoogleFailed);
                    context.HandleResponse();
                    return Task.CompletedTask;
                };
            });
    }

    internal static void Map(WebApplication app, InternationalAuthOptions options, AccountAuthenticationStore accounts,
        Func<InternationalSmtpOptions, MailMessage, CancellationToken, Task>? sendEmail = null)
    {
        sendEmail ??= SendEmailAsync;
        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments(Prefix))
            {
                context.Response.Headers.CacheControl = "no-store";
                context.Response.Headers["Referrer-Policy"] = "no-referrer";
                if (options.Origin is { } origin)
                {
                    context.Request.Scheme = origin.Scheme;
                    context.Request.Host = HostString.FromUriComponent(origin.Authority);
                }
            }
            await next(context);
        });
        app.UseRateLimiter();
        if (options.Google is not null) app.UseAuthentication();

        var routes = app.MapGroup(Prefix);
        routes.MapGet("/status", () => Results.Json(new
        {
            email = options.Smtp is not null,
            google = options.Google is not null,
            canEnroll = options.Smtp is not null,
            qqWhitelistRequired = false,
        }));

        routes.MapPost("/logout", (HttpContext context, LogoutInput input) =>
        {
            if (options.Origin is not null && !IsSameOrigin(context, options))
                return Problem(403, "无法验证请求来源。");
            if (input.Token is not { Length: 43 } token
                || !token.All(character => char.IsAsciiLetterOrDigit(character) || character is '-' or '_'))
                return Problem(400, "会话凭据格式无效。");
            try
            {
                accounts.RevokeSession(input.Account ?? "", token);
                return Results.NoContent();
            }
            catch (PlayerDataValidationException error) { return Problem(400, error.Message); }
        }).RequireRateLimiting("international-auth");

        routes.MapPost("/email/start", async (HttpContext context, EmailStart input) =>
        {
            if (options.Smtp is not { } smtp) return Problem(503, "邮箱注册暂未开放。");
            if (!IsSameOrigin(context, options)) return Problem(403, "无法验证请求来源。");
            var emailKey = AccountAuthenticationStore.NormalizeInternationalEmail(input.Email);
            if (emailKey is null) return Problem(400, "请输入有效的邮箱地址。");
            var mail = accounts.BeginInternationalEmailRegistration(options.Scope!, emailKey);
            if (mail is null) return Results.NoContent();
            try
            {
                var address = input.Email!.Trim();
                using var message = mail.VerificationToken is { } token
                    ? VerificationMessage(smtp, address, new Uri(options.Origin!, "/home#verify-email=" + token).AbsoluteUri, recovery: false)
                    : ExistingAccountMessage(smtp, address, options.Origin!);
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
                timeout.CancelAfter(TimeSpan.FromSeconds(15));
                await sendEmail(smtp, message, timeout.Token);
            }
            catch (Exception error) when (error is SmtpException or IOException or OperationCanceledException)
            {
                accounts.CancelInternationalEmailRegistration(options.Scope!, mail.DeliveryKey);
                Console.Error.WriteLine($"[邮箱注册] 邮件投递失败：{error.GetType().Name}。");
                return Problem(503, "暂时无法发送邮件，请稍后重试。");
            }
            return Results.NoContent();
        }).RequireRateLimiting("international-email");

        routes.MapPost("/recovery/start", async (HttpContext context, RecoveryStart input) =>
        {
            if (options.Smtp is not { } smtp) return Problem(503, "找回密码邮件服务暂未开放，请联系管理员。");
            if (!IsSameOrigin(context, options)) return Problem(403, "无法验证请求来源。");
            RecoveryMail? mail;
            try { mail = accounts.BeginPasswordRecovery(options.Scope!, input.Contact ?? ""); }
            catch (PlayerDataValidationException error) { return Problem(400, error.Message); }
            if (mail is null) return Results.NoContent();
            var link = new Uri(options.Origin!, "/recover#reset-password=" + mail.Token).AbsoluteUri;
            try
            {
                using var message = VerificationMessage(smtp, mail.Address, link, recovery: true);
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
                timeout.CancelAfter(TimeSpan.FromSeconds(15));
                await sendEmail(smtp, message, timeout.Token);
            }
            catch (Exception error) when (error is SmtpException or IOException or OperationCanceledException)
            {
                accounts.CancelPasswordRecovery(options.Scope!, mail.Token);
                Console.Error.WriteLine($"[密码找回] 邮件投递失败：{error.GetType().Name}。");
            }
            return Results.NoContent();
        }).RequireRateLimiting("international-email");

        routes.MapPost("/recovery/complete", (HttpContext context, RecoveryComplete input) =>
        {
            if (options.Smtp is null) return Problem(503, "找回密码邮件服务暂未开放，请联系管理员。");
            if (!IsSameOrigin(context, options)) return Problem(403, "无法验证请求来源。");
            try
            {
                accounts.CompletePasswordRecovery(options.Scope!, input.Token ?? "", input.Password ?? "");
                return Results.NoContent();
            }
            catch (PlayerDataValidationException error) { return Problem(400, error.Message); }
        }).RequireRateLimiting("international-auth");

        routes.MapPost("/email/complete", (HttpContext context, EmailComplete input) =>
        {
            if (options.Smtp is null) return Problem(503, "邮箱注册暂未开放。");
            if (!IsSameOrigin(context, options)) return Problem(403, "无法验证请求来源。");
            try
            {
                return Results.Json(accounts.RegisterInternationalEmail(options.Scope!, input.Token ?? "", input.Account ?? "", input.Password ?? ""));
            }
            catch (PlayerDataValidationException error) { return Problem(400, error.Message); }
        }).RequireRateLimiting("international-auth");

        routes.MapGet("/google/start", () => options.Google is null
            ? Problem(503, "Google 登录暂未开放。")
            : Results.Challenge(new AuthenticationProperties { RedirectUri = "/home" }, [GoogleScheme]))
            .RequireRateLimiting("international-auth");

        routes.MapPost("/google/complete", (HttpContext context) =>
        {
            if (options.Google is null) return Problem(503, "Google 登录暂未开放。");
            if (!IsSameOrigin(context, options)) return Problem(403, "无法验证请求来源。");
            context.Response.Cookies.Delete(GoogleCookie, GoogleCookieOptions(deleting: true));
            var session = accounts.RedeemGoogleSignInTicket(options.Scope!, context.Request.Cookies[GoogleCookie]);
            return session is null ? Problem(400, "Google 登录已失效，请重试。") : Results.Json(session);
        }).RequireRateLimiting("international-auth");
    }

    private static async Task ReadGoogleProfileAsync(OAuthCreatingTicketContext context)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, context.Options.UserInformationEndpoint);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", context.AccessToken);
        using var response = await context.Backchannel.SendAsync(request, context.HttpContext.RequestAborted);
        response.EnsureSuccessStatusCode();
        using var body = JsonDocument.Parse(await response.Content.ReadAsStreamAsync(context.HttpContext.RequestAborted));
        var root = body.RootElement;
        if (!root.TryGetProperty("email_verified", out var verified) || verified.ValueKind != JsonValueKind.True
            || !root.TryGetProperty("sub", out var sub) || sub.GetString() is not { Length: > 0 } subject
            || !root.TryGetProperty("email", out var address)
            || AccountAuthenticationStore.NormalizeInternationalEmail(address.GetString()) is not { } email)
            throw new InvalidOperationException("Google 未提供有效的已验证账号资料。");
        context.Identity!.AddClaim(new Claim(ClaimTypes.NameIdentifier, subject));
        context.Identity.AddClaim(new Claim(ClaimTypes.Email, email));
    }

    private static string RateLimitKey(HttpContext context)
        => (ReadVerifiedClientIp(context) ?? context.Connection.RemoteIpAddress)?.ToString() ?? "未知来源";

    private static IPAddress? ReadVerifiedClientIp(HttpContext context)
    {
        if (context.Connection.RemoteIpAddress is not { } remote || !IPAddress.IsLoopback(remote)
            || !IPAddress.TryParse(context.Request.Headers["X-GrandUMI-Proxy-Peer"], out var peer)
            || !CloudflareNetworks.Any(network => network.Contains(peer)))
            return null;
        return IPAddress.TryParse(context.Request.Headers["X-GrandUMI-Client-IP"], out var client) ? client : null;
    }

    private static bool IsSameOrigin(HttpContext context, InternationalAuthOptions options)
        => string.Equals(context.Request.Headers.Origin.ToString(), options.Origin?.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase);

    private static CookieOptions GoogleCookieOptions(bool deleting = false)
        => new() { Path = "/", Secure = true, HttpOnly = true, SameSite = SameSiteMode.Strict, MaxAge = deleting ? null : TimeSpan.FromMinutes(3) };

    private static IResult Problem(int status, string message)
        => Results.Json(new { message }, statusCode: status);

    private static MailMessage VerificationMessage(InternationalSmtpOptions options, string address, string link, bool recovery)
        => new(options.From, address,
            recovery ? "重设 GrandUMI 密码 | Reset your GrandUMI password" : "验证你的 GrandUMI 邮箱 | Verify your GrandUMI email",
            recovery ? $"请在 30 分钟内打开链接设置新密码。如果并非你本人申请，请忽略此邮件。\nOpen this link within 30 minutes to reset your password.\n\n{link}" :
            $"请在 30 分钟内打开链接来创建账号。\nOpen this link within 30 minutes to create your account.\n\n{link}");

    private static MailMessage ExistingAccountMessage(InternationalSmtpOptions options, string address, Uri origin)
        => new(options.From, address, "登录已有 GrandUMI 账号 | Sign in to GrandUMI",
            $"""
            此邮箱已关联 GrandUMI 账号。请使用原来的登录方式。已绑定 QQ 的玩家可用完整 QQ 邮箱和原密码登录。
            登录 / Sign in: {new Uri(origin, "/home#sign-in")}
            忘记密码 / Forgot password: {new Uri(origin, "/recover")}

            This email is linked to an existing GrandUMI account. Use your original sign-in method.
            如果这次注册申请并非由你发起，可忽略此邮件。If you did not request this email, you can ignore it.
            """);

    private static async Task SendEmailAsync(InternationalSmtpOptions options, MailMessage message, CancellationToken cancel)
    {
        using var smtp = new SmtpClient(options.Host, options.Port)
        {
            Credentials = new NetworkCredential(options.Username, options.Password),
            EnableSsl = true,
        };
        await smtp.SendMailAsync(message, cancel);
    }

    internal sealed record RecoveryStart(string? Contact);
    internal sealed record LogoutInput(string? Account, string? Token);
    internal sealed record RecoveryComplete(string? Token, string? Password);
    internal sealed record EmailStart(string? Email);
    internal sealed record EmailComplete(string? Token, string? Account, string? Password);
}
