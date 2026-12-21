using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using GrandUmi.Admin;
using GrandUMI.Game.Hex;
using GrandUMI.Persistence;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Caching.Memory;

var data = new AdminData();
var game = new AdminGameClient(data);
var maintenance = new AdminMaintenance(game);
var titles = new AdminTitles(game);
var matchEnvironment = new AdminMatchEnvironment(game);
var leaderIntroQuotes = new AdminLeaderIntroQuotes(game);
var builder = WebApplication.CreateBuilder(args);
var port = int.Parse(Environment.GetEnvironmentVariable("GRANDUMI_ADMIN_PORT") ?? "4173");
builder.WebHost.UseUrls($"http://127.0.0.1:{port}");
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 16 * 1024);
builder.Logging.AddFilter("Microsoft.AspNetCore.Hosting.Diagnostics", LogLevel.Warning);
builder.Services.AddMemoryCache(options => options.SizeLimit = 2048);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.AddFixedWindowLimiter("校验", limiter => { limiter.PermitLimit = 3; limiter.Window = TimeSpan.FromMinutes(1); });
    options.AddFixedWindowLimiter("登录", limiter =>
    {
        limiter.PermitLimit = 20;
        limiter.Window = TimeSpan.FromMinutes(1);
        limiter.QueueLimit = 0;
    });
});
var app = builder.Build();
app.Lifetime.ApplicationStopped.Register(data.Dispose);
var sessions = app.Services.GetRequiredService<IMemoryCache>();
var production = data.Production;
const string productionHost = "admin.grand-umi.com";
const string productionOrigin = "https://" + productionHost;
var cookie = production ? "__Host-grandumi_admin_session" : "grandumi_admin_session";
var cookiePath = production ? "/" : "/api";
app.Use(async (context, next) =>
{
    var request = context.Request;
    var response = context.Response;
    if (production ? request.Host.Value != productionHost : request.Host.Host is not ("127.0.0.1" or "localhost"))
    { response.StatusCode = 403; return; }
    var expectedOrigin = production ? productionOrigin : $"{request.Scheme}://{request.Host}";
    response.Headers.XContentTypeOptions = "nosniff";
    response.Headers["Referrer-Policy"] = "no-referrer";
    response.Headers.ContentSecurityPolicy = "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";
    if (request.Path.StartsWithSegments("/api"))
    {
        response.Headers.CacheControl = "no-store";
        if (HttpMethods.IsPost(request.Method) &&
            (request.Headers["X-GrandUMI-Admin"] != "1" ||
             ((production || request.Headers.Origin.Count > 0) && request.Headers.Origin.ToString() != expectedOrigin)))
        { response.StatusCode = 403; return; }
    }
    try { await next(); }
    catch (Exception ex) when (!response.HasStarted && request.Path.StartsWithSegments("/api"))
    {
        response.StatusCode = ex switch {
            OperationsCenterException { Code: "not_found" } => 404,
            OperationsCenterException { Code: "invalid_transition" or "request_conflict" } => 409,
            OperationsCenterException or QqAccessValidationException or BadHttpRequestException => 400,
            _ => 503 };
        await response.WriteAsJsonAsync(new { error = response.StatusCode == 503 ? "暂时无法读取业务数据，请稍后重试。" : ex is BadHttpRequestException ? "请求格式无效。" : ex.Message });
    }
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();
app.UseRateLimiter();

AdminSession? Session(HttpContext context)
{
    if (!context.Request.Cookies.TryGetValue(cookie, out var token) ||
        !sessions.TryGetValue<AdminSession>(token, out var session) || session is null) return null;
    if (data.Demo) return session;
    var identity = data.CurrentIdentity(session.Account);
    if (identity != null && AdminData.Stamp(identity) == session.Stamp) return session;
    sessions.Remove(token);
    return null;
}

IResult StartSession(HttpContext context, string account, string stamp)
{
    if (context.Request.Cookies.TryGetValue(cookie, out var old)) sessions.Remove(old);
    var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    sessions.Set(token, new AdminSession(account, stamp), new MemoryCacheEntryOptions {
        AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(4), Size = 1 });
    context.Response.Cookies.Append(cookie, token, new CookieOptions { HttpOnly = true, SameSite = SameSiteMode.Strict,
        Secure = production || context.Request.IsHttps, Path = cookiePath, MaxAge = TimeSpan.FromHours(4) });
    return Results.Ok(new { account, demo = data.Demo, production });
}

app.MapGet("/api/session", (HttpContext c) => Results.Ok(new { account = Session(c)?.Account, demo = data.Demo, production }));
app.MapGet("/internal/ready", () => data.CheckDatabases() ? Results.Ok(new { ready = true, production }) : Results.StatusCode(503));
app.MapPost("/api/session/demo", (HttpContext c) => data.Demo ? StartSession(c, "演练管理员", "demo") : Results.NotFound()).RequireRateLimiting("登录");
app.MapPost("/api/session/login", (Login input, HttpContext c) =>
{
    if (data.Demo || string.IsNullOrWhiteSpace(input.Account) || string.IsNullOrEmpty(input.Password)) return Results.Unauthorized();
    var identity = data.Verify(input.Account.Trim(), input.Password);
    return identity is null ? Results.Unauthorized() : StartSession(c, identity.Account, AdminData.Stamp(identity));
}).RequireRateLimiting("登录");
app.MapPost("/api/session/logout", (HttpContext c) =>
{
    if (c.Request.Cookies.TryGetValue(cookie, out var token)) sessions.Remove(token);
    c.Response.Cookies.Delete(cookie, new CookieOptions { Path = cookiePath, Secure = production, HttpOnly = true, SameSite = SameSiteMode.Strict });
    return Results.NoContent();
});

var api = app.MapGroup("/api/work").AddEndpointFilter(async (ctx, next) =>
{
    var actor = Session(ctx.HttpContext);
    if (actor is null) return Results.Unauthorized();
    ctx.HttpContext.Items["actor"] = actor.Account;
    return await next(ctx);
});
api.MapCardTranslator();
api.MapGet("/overview", () =>
{
    var queue = data.Cases.ListCases(new(Status:"new", Limit:5));
    var byStatus = data.CaseCounts();
    var events = data.Events();
    return new { metrics = new { byStatus, total = byStatus.Values.Sum() }, queue = queue.Items, events = events.Where(e => e.Status == "pending").Take(3),
        pendingEvents = data.HasEvents ? events.Count(e => e.Status == "pending") : (int?)null,
        audit = data.Cases.ListPrivilegedAudit(0, 4).Select(AuditRow), sampledAt = DateTimeOffset.UtcNow };
});
api.MapGet("/cases", (string? status, string? account, int? offset) =>
    data.Cases.ListCases(new(Status: status, Account: account, Offset: Math.Max(0, offset ?? 0), Limit:25)));
api.MapGet("/cases/{id}", (string id) => data.Cases.GetCase(id));
api.MapPost("/cases/{id}/triage", (string id, Triage input, HttpContext c) =>
{
    if (string.IsNullOrWhiteSpace(input.Note) || input.Note.Length > 1000 || !Guid.TryParse(input.RequestId, out _))
        return Results.BadRequest(new { error = "请填写 1 至 1000 字的分诊备注和有效请求编号。" });
    var actor = (string)c.Items["actor"]!;
    return Results.Ok(data.Cases.TransitionCase(actor, "admin_site", id, "triaged", actor, null, input.Note.Trim(), input.RequestId));
});
api.MapPost("/cases/{id}/transition", (string id, Transition input, HttpContext c) =>
{
    if (!Guid.TryParse(input.RequestId, out _) || string.IsNullOrWhiteSpace(input.Note))
        return Results.BadRequest(new { error = "请填写处置备注。" });
    return Results.Ok(data.Cases.TransitionCase((string)c.Items["actor"]!, "admin_site", id, input.Status,
        input.Assignee, input.Disposition, input.Note, input.RequestId));
});
api.MapPost("/cases/{id}/penalties", (string id, PenaltyInput input, HttpContext c) =>
{
    if (!Guid.TryParse(input.RequestId, out _) || !DateTimeOffset.TryParse(input.ExpiresAt, out var expires))
        return Results.BadRequest(new { error = "请核对处罚期限。" });
    return Results.Ok(data.Cases.ApplyPenalty((string)c.Items["actor"]!, "admin_site", id,
        input.Account, input.Kind, expires.UtcDateTime, input.Reason, input.RequestId));
});
api.MapPost("/cases/{id}/penalties/{penaltyId}/revoke", (string id, string penaltyId, Triage input, HttpContext c) =>
{
    if (!Guid.TryParse(input.RequestId, out _) || !data.Cases.GetCase(id).Penalties.Any(p => p.PenaltyId == penaltyId))
        return Results.BadRequest(new { error = "处罚记录与当前案件不符。" });
    return Results.Ok(data.Cases.RevokePenalty((string)c.Items["actor"]!, "admin_site", penaltyId, input.Note, input.RequestId));
});
api.MapPost("/players", (Search input, HttpContext c) =>
{
    if (string.IsNullOrWhiteSpace(input.Query) || input.Query.Length > 32 || input.By is not ("qq" or "player"))
        return Results.BadRequest(new { error = "请输入有效的账号、昵称或完整 QQ 号。" });
    var actor = (string)c.Items["actor"]!;
    var trace = Guid.NewGuid().ToString("N");
    var digest = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input.Query)));
    data.Cases.AppendPrivilegedAudit(actor, "admin_site", "admin_player_search", input.By, trace, "requested",
        System.Text.Json.JsonSerializer.Serialize(new { queryHash = digest }));
    try
    {
        var matches = data.Players.SearchAccountsForAdmin(input.Query.Trim(), input.By);
        data.Cases.AppendPrivilegedAudit(actor, "admin_site", "admin_player_search", input.By, trace+"-result",
            "success", System.Text.Json.JsonSerializer.Serialize(new { correlation = trace, count = matches.Count }));
        return Results.Ok(matches.Select(p => new { p.Account, p.DisplayName, p.QqMasked, p.BindingRevision, p.LastLoginAt }));
    }
    catch (QqAccessValidationException)
    {
        data.Cases.AppendPrivilegedAudit(actor, "admin_site", "admin_player_search", input.By, trace+"-result",
            "failed", System.Text.Json.JsonSerializer.Serialize(new { correlation = trace }));
        throw;
    }
});
api.MapGet("/player-titles", (string? account, CancellationToken ct) => titles.Read(account, ct));
api.MapPost("/player-titles", (AdminTitles.Grant command, HttpContext c) =>
    titles.Write((string)c.Items["actor"]!, command, c.RequestAborted));
api.MapGet("/events", () => new { available = data.HasEvents, items = data.Events() });
api.MapGet("/match-environment", (CancellationToken ct) => matchEnvironment.Read(ct));
api.MapPost("/match-environment", (AdminMatchEnvironment.Change command, HttpContext c) =>
    matchEnvironment.Write((string)c.Items["actor"]!, command, c.RequestAborted));
api.MapGet("/leader-intro-quotes", (CancellationToken ct) => leaderIntroQuotes.Read(ct));
api.MapPost("/leader-intro-quotes", (AdminLeaderIntroQuotes.Change command, HttpContext c) =>
    leaderIntroQuotes.Write((string)c.Items["actor"]!, command, c.RequestAborted));
api.MapGet("/rules", () =>
{
    var active = data.ActiveHex();
    return HexCatalog.Configurable.Select(h => new { h.Id, h.Name, tier = active.TierOf(h.Id).ToString(), h.Description });
});
api.MapGet("/findings", () => data.Cases.ListConsistencyFindings("open").Select(f => new {
    f.Id, f.Scope, f.FindingKey, f.Status, f.Severity, f.LastSeenAt }));
api.MapGet("/audit/verify", () => new { valid = data.Cases.VerifyAuditChain() }).RequireRateLimiting("校验");
api.MapGet("/runtime", () => data.Runtime());
api.MapGet("/maintenance", (CancellationToken ct) => maintenance.Read(ct));
api.MapPost("/maintenance", (AdminMaintenance.Change command, HttpContext c) =>
    maintenance.Write((string)c.Items["actor"]!, command, c.RequestAborted));
api.MapGet("/operations", () => new { mode = data.Demo ? "本地演练" : "业务库", cases = data.Cases.GetCaseMetrics().Total,
    eventsConnected = data.HasEvents, sampledAt = DateTimeOffset.UtcNow });
api.MapGet("/audit", (int? offset) => data.Cases.ListPrivilegedAudit(Math.Max(0,offset ?? 0), 25).Select(AuditRow));
app.Run();

static object AuditRow(PrivilegedAuditEntry entry) => new { entry.Id, entry.ActorAccount, entry.Operation,
    entry.Target, entry.Result, entry.CreatedAt, entry.Source };

internal record Login(string Account, string Password);
internal record Triage(string Note, string RequestId);
internal record Transition(string Status, string? Assignee, string? Disposition, string Note, string RequestId);
internal record PenaltyInput(string Account, string Kind, string ExpiresAt, string Reason, string RequestId);
internal record Search(string Query, string By);
internal record AdminSession(string Account, string Stamp);
