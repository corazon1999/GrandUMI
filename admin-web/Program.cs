using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using GrandUmi.Admin;
using GrandUMI.Game.Hex;
using GrandUMI.Persistence;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Caching.Memory;

var data = new AdminData();
var builder = WebApplication.CreateBuilder(args);
var port = int.Parse(Environment.GetEnvironmentVariable("GRANDUMI_ADMIN_PORT") ?? "4173");
builder.WebHost.UseUrls($"http://127.0.0.1:{port}");
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 16 * 1024);
builder.Logging.AddFilter("Microsoft.AspNetCore.Hosting.Diagnostics", LogLevel.Warning);
builder.Services.AddMemoryCache(options => options.SizeLimit = 2048);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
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
const string cookie = "grandumi_admin_session";
app.Use(async (context, next) =>
{
    var request = context.Request;
    var response = context.Response;
    if (request.Host.Host is not ("127.0.0.1" or "localhost")) { response.StatusCode = 403; return; }
    response.Headers.XContentTypeOptions = "nosniff";
    response.Headers["Referrer-Policy"] = "no-referrer";
    response.Headers.ContentSecurityPolicy = "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";
    if (request.Path.StartsWithSegments("/api"))
    {
        response.Headers.CacheControl = "no-store";
        if (HttpMethods.IsPost(request.Method) &&
            (request.Headers["X-GrandUMI-Admin"] != "1" ||
             (request.Headers.Origin.Count > 0 && request.Headers.Origin.ToString() != $"{request.Scheme}://{request.Host}")))
        { response.StatusCode = 403; return; }
    }
    try { await next(); }
    catch (Exception ex) when (!response.HasStarted && request.Path.StartsWithSegments("/api"))
    {
        response.StatusCode = ex switch {
            OperationsCenterException { Code: "not_found" } => 404,
            OperationsCenterException { Code: "invalid_transition" } => 409,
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
        Secure = context.Request.IsHttps, Path = "/api", MaxAge = TimeSpan.FromHours(4) });
    return Results.Ok(new { account, demo = data.Demo });
}

app.MapGet("/api/session", (HttpContext c) => Results.Ok(new { account = Session(c)?.Account, demo = data.Demo }));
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
    c.Response.Cookies.Delete(cookie, new CookieOptions { Path = "/api" });
    return Results.NoContent();
});

var api = app.MapGroup("/api/work").AddEndpointFilter(async (ctx, next) =>
{
    var actor = Session(ctx.HttpContext);
    if (actor is null) return Results.Unauthorized();
    ctx.HttpContext.Items["actor"] = actor.Account;
    return await next(ctx);
});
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
    // 业务库首版仅查询，演练库使用项目既有的事务和审计实现完成分诊。
    if (!data.Demo) return Results.StatusCode(403);
    return Results.Ok(data.Cases.TransitionCase(actor, "admin_site", id, "triaged", actor, null, input.Note.Trim(), input.RequestId));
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
        return Results.Ok(matches.Select(p => new { p.Account, p.DisplayName, p.QqMasked, p.QqCurrentlyWhitelisted, p.BindingRevision, p.LastLoginAt }));
    }
    catch (QqAccessValidationException)
    {
        data.Cases.AppendPrivilegedAudit(actor, "admin_site", "admin_player_search", input.By, trace+"-result",
            "failed", System.Text.Json.JsonSerializer.Serialize(new { correlation = trace }));
        throw;
    }
});
api.MapGet("/events", () => new { available = data.HasEvents, items = data.Events() });
api.MapGet("/rules", () => HexCatalog.Configurable.Select(h => new { h.Id, h.Name, tier = h.Tier.ToString(), h.Description }));
api.MapGet("/operations", () => new { mode = data.Demo ? "本地演练" : "业务库", cases = data.Cases.GetCaseMetrics().Total,
    eventsConnected = data.HasEvents, sampledAt = DateTimeOffset.UtcNow });
api.MapGet("/audit", (int? offset) => data.Cases.ListPrivilegedAudit(Math.Max(0,offset ?? 0), 25).Select(AuditRow));
app.Run();

static object AuditRow(PrivilegedAuditEntry entry) => new { entry.Id, entry.ActorAccount, entry.Operation,
    entry.Target, entry.Result, entry.CreatedAt, entry.Source };

internal record Login(string Account, string Password);
internal record Triage(string Note, string RequestId);
internal record Search(string Query, string By);
internal record AdminSession(string Account, string Stamp);
