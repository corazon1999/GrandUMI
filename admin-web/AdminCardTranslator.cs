using System.Text.Json;

namespace GrandUmi.Admin;

internal static class AdminCardTranslator
{
    private static readonly Lazy<Dictionary<string, JsonElement>> Cards = new(() =>
    {
        using var data = Open("cards.json");
        return JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(data)!;
    });

    // 只映射明确允许的文件，查库用的整包和源码不对浏览器提供。
    private static Stream Open(string file) =>
        typeof(AdminCardTranslator).Assembly.GetManifestResourceStream("Studio." + file)
        ?? throw new InvalidOperationException("管理站制图资源缺失。");

    public static void MapCardTranslator(this RouteGroupBuilder work)
    {
        var group = work.MapGroup("/card-translator");
        group.MapGet("/access", (HttpContext c) => Results.Ok(new { account = (string)c.Items["actor"]! }));
        group.MapGet("/index.html", (HttpContext c) =>
        {
            var extra = c.Request.Query["vision"] == "1" ? " https: http://127.0.0.1:17863" : "";
            c.Response.Headers.ContentSecurityPolicy = "default-src 'self'; img-src 'self' blob:; frame-ancestors 'self'; " +
                "object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'" + extra;
            return Results.Stream(Open("index.html"), "text/html; charset=utf-8");
        });
        group.MapGet("/studio.js", () => Results.Stream(Open("studio.js"), "text/javascript; charset=utf-8"));
        group.MapGet("/studio.css", () => Results.Stream(Open("studio.css"), "text/css; charset=utf-8"));
        group.MapGet("/sample.jpg", () => Results.Stream(Open("sample.jpg"), "image/jpeg"));
        group.MapGet("/fonts/{file}", IResult (string file) =>
            file.EndsWith(".woff2", StringComparison.Ordinal) &&
            typeof(AdminCardTranslator).Assembly.GetManifestResourceStream("Studio." + file) is { } font
                ? Results.Stream(font, "font/woff2") : Results.NotFound());
        group.MapGet("/reference", IResult (string number) =>
            number.Length <= 16 && Cards.Value.TryGetValue(number.ToUpperInvariant(), out var card)
                ? Results.Json(card) : Results.BadRequest());
    }
}
