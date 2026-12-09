using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using GrandUMI.Persistence;
using Microsoft.AspNetCore.Authentication.OAuth;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;

namespace GrandUMI.Tests;

public sealed class InternationalAuthTests : IDisposable
{
    private const string Scope = "hk-test-01";
    private const string Origin = "https://test.grand-umi.com";
    private const string AuthPath = "/backend/auth";
    private readonly string _directory;
    private readonly SharedAccountDatabase _database;
    private readonly AccountAuthenticationStore _accounts;

    public InternationalAuthTests()
    {
        var root = Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")
            ?? throw new InvalidOperationException("海外账号测试需要 GrandUMI 临时目录。");
        _directory = Path.Combine(root, Guid.NewGuid().ToString("N"));
        var players = new PlayerDataStore(Path.Combine(_directory, "players.db"));
        players.Initialize();
        players.Login("释迦");
        players.Login("Mainland");
        players.Login("Unbound");
        players.Login("Removed");
        _database = new SharedAccountDatabase(Path.Combine(_directory, "accounts.db"));
        _accounts = new AccountAuthenticationStore(players, _database);
        _accounts.Initialize();
    }

    [Fact]
    public void 海外账号与QQ账号共用对局准入且测试服资格不跨环境()
    {
        var access = new QqAccessStore(_database, ["释迦"], internationalScope: Scope);
        access.Initialize();
        Assert.True(_accounts.Authenticate("Mainland", "valid-password", null).Success);
        access.Import("释迦", "[\"12345\",\"23456\"]");
        Assert.True(access.EvaluateLogin("Mainland", "12345").Allowed);

        var token = _accounts.BeginInternationalEmailRegistration(Scope, "PLAYER@EXAMPLE.TEST")!.VerificationToken!;
        Assert.Null(_accounts.BeginInternationalEmailRegistration(Scope, "PLAYER@EXAMPLE.TEST"));
        Assert.Throws<PlayerDataValidationException>(() =>
            _accounts.RegisterInternationalEmail("other", token, "Overseas", "valid-password"));
        Assert.Throws<PlayerDataValidationException>(() =>
            _accounts.RegisterInternationalEmail(Scope, token, "mainland", "valid-password"));
        var session = _accounts.RegisterInternationalEmail(Scope, token, "Overseas", "valid-password");
        Assert.Throws<PlayerDataValidationException>(() =>
            _accounts.RegisterInternationalEmail(Scope, token, "OtherAccount", "valid-password"));
        Assert.Equal("Overseas", _accounts.ResolveSignInAccount("Player@Example.Test", Scope));
        Assert.Null(_accounts.ResolveSignInAccount("Player@Example.Test", "other"));
        Assert.True(_accounts.Authenticate(session.Account, null, session.AuthToken).Success);

        Assert.True(access.EvaluateLogin("Overseas", null).UsesInternationalAccess);
        Assert.True(access.CheckNewGameAccess("Overseas").Allowed);
        Assert.Equal("共用房间", access.ExecuteNewGameAdmission(["Mainland", "Overseas"], () => "共用房间"));
        Assert.False(new QqAccessStore(_database, internationalScope: "other").CheckNewGameAccess("Overseas").Allowed);

        access.Import("释迦", "[\"23456\"]");
        Assert.True(access.CheckNewGameAccess("Overseas").Allowed);
        Assert.Throws<QqAccessDeniedException>(() =>
            access.ExecuteNewGameAdmission(["Mainland", "Overseas"], () => "应被拒绝"));
    }

    [Fact]
    public void 停用白名单后已验证账号可以登录与共同开局()
    {
        var whitelistAccess = new QqAccessStore(_database, ["释迦"]);
        var openAccess = new QqAccessStore(_database, requiresWhitelist: false);
        whitelistAccess.Initialize();

        var first = _accounts.Authenticate("Unbound", "valid-password", null);
        var second = _accounts.Authenticate("Removed", "valid-password", null);
        Assert.True(first.Success);
        Assert.True(second.Success);
        Assert.False(_accounts.Authenticate(first.Account, "incorrect-password", null).Success);
        Assert.True(openAccess.EvaluateLogin(first.Account, null).Allowed);
        Assert.True(openAccess.CheckNewGameAccess(first.Account).Allowed);

        whitelistAccess.Import("释迦", "[\"12345\",\"23456\"]");
        Assert.True(whitelistAccess.EvaluateLogin(second.Account, "12345").Allowed);
        whitelistAccess.Import("释迦", "[\"23456\"]");

        Assert.False(whitelistAccess.EvaluateLogin(first.Account, null).Allowed);
        Assert.False(whitelistAccess.CheckNewGameAccess(second.Account).Allowed);
        Assert.True(openAccess.EvaluateLogin(second.Account, null).Allowed);
        Assert.True(openAccess.CheckNewGameAccess(second.Account).Allowed);
        Assert.Equal(1, openAccess.ExecuteNewGameAdmission([first.Account, second.Account], () => 1));
        Assert.Throws<QqAccessDeniedException>(() => openAccess.ExecuteNewGameAdmission([null], () => 1));
        Assert.Equal(1, whitelistAccess.GetStatus().MemberCount);
    }

    [Fact]
    public void 停用白名单后管理绑定不需要成员名单且仍限制重复绑定()
    {
        var access = new QqAccessStore(_database, requiresWhitelist: false);
        Assert.False(access.GetStatus().Initialized);

        var bound = access.AdminUpdateBinding("释迦", "Unbound", "set", "12345", 0, Guid.NewGuid().ToString("N"));
        Assert.Equal("12345", bound.Qq);
        Assert.Equal("Unbound", Assert.Single(access.SearchAccountsForAdmin("12345", "qq")).Account);
        Assert.True(access.GetAccountBindingStatus("Unbound").Bound);
        Assert.Throws<QqAccessValidationException>(() =>
            access.AdminUpdateBinding("释迦", "Removed", "set", "12345", 0, Guid.NewGuid().ToString("N")));
        access.AdminUpdateBinding("释迦", "Unbound", "unbind", null, bound.Revision, Guid.NewGuid().ToString("N"));
        Assert.False(access.GetAccountBindingStatus("Unbound").Bound);
        Assert.False(access.GetStatus().Initialized);
    }

    [Fact]
    public void 开放注册保留管理员账号且存量无密码账号不能仅凭用户名设密()
    {
        const string password = "valid-password";
        foreach (var intent in new[] { AccountAuthenticationIntent.Legacy, AccountAuthenticationIntent.SetUpPassword })
        {
            var result = _accounts.Authenticate("释迦", password, null, intent, allowUnverifiedAccountClaim: false);
            Assert.False(result.Success);
            Assert.False(result.NeedsPasswordSetup);
            Assert.Contains("核实身份", result.Message);
        }

        Assert.False(_accounts.Authenticate("栗子", password, null, AccountAuthenticationIntent.Register,
            allowUnverifiedAccountClaim: false).Success);
        Assert.False(_accounts.Authenticate("test@example.test", password, null, AccountAuthenticationIntent.Register,
            allowUnverifiedAccountClaim: false).Success);
        Assert.False(_accounts.Authenticate("Ordinary", password, null, AccountAuthenticationIntent.Register,
            allowUnverifiedAccountClaim: false).Success);
        var token = _accounts.BeginInternationalEmailRegistration(Scope, "ORDINARY@EXAMPLE.TEST")!.VerificationToken!;
        _accounts.RegisterInternationalEmail(Scope, token, "Ordinary", password);
        Assert.True(_accounts.Authenticate("Ordinary", password, null, AccountAuthenticationIntent.SignIn,
            allowUnverifiedAccountClaim: false).Success);
        Assert.True(new QqAccessStore(_database, internationalScope: Scope, requiresWhitelist: false)
            .EvaluateLogin("Ordinary", null).Allowed);
        Assert.Equal(QqLoginAccessKind.InternationalUnavailable,
            new QqAccessStore(_database, internationalScope: "other", requiresWhitelist: false)
                .EvaluateLogin("Ordinary", null).Kind);
    }

    [Fact]
    public void Google仅按主体登录且票据不能重放或代替口令()
    {
        SeedExistingGoogleAccount("google-first");
        var token = _accounts.CreateGoogleSignInTicket(Scope, "google-first");
        Assert.Null(_accounts.RedeemGoogleSignInTicket("other", token));
        var session = Assert.IsType<InternationalSession>(_accounts.RedeemGoogleSignInTicket(Scope, token));
        Assert.Null(_accounts.RedeemGoogleSignInTicket(Scope, token));
        Assert.True(_accounts.Authenticate(session.Account, null, session.AuthToken).Success);
        Assert.False(_accounts.Authenticate(session.Account, "guessed-password", null, AccountAuthenticationIntent.SetUpPassword).Success);
        Assert.Throws<PlayerDataValidationException>(() =>
            _accounts.CreateGoogleSignInTicket(Scope, "google-second"));
        Assert.Throws<PlayerDataValidationException>(() =>
            _accounts.CreateGoogleSignInTicket("other", "google-first"));
        var next = _accounts.CreateGoogleSignInTicket(Scope, "google-first");
        Assert.Equal(session.Account, _accounts.RedeemGoogleSignInTicket(Scope, next)!.Account);
    }

    [Fact]
    public async Task 退出登录只撤销当前令牌且可重复提交()
    {
        var registration = _accounts.BeginInternationalEmailRegistration(Scope, "logout@example.test")!.VerificationToken!;
        var outgoing = _accounts.RegisterInternationalEmail(Scope, registration, "LogoutPlayer", "valid-password");
        var other = _accounts.Authenticate(outgoing.Account, "valid-password", null);
        Assert.True(other.Success);

        var options = new InternationalAuthOptions(Scope, new Uri(Origin), null, null);
        var builder = WebApplication.CreateSlimBuilder([]);
        builder.Logging.ClearProviders();
        builder.WebHost.UseKestrel(server => server.Listen(IPAddress.Loopback, 0));
        InternationalAuthEndpoints.ConfigureServices(builder.Services, options, _accounts);
        await using var app = builder.Build();
        app.UseRouting();
        InternationalAuthEndpoints.Map(app, options, _accounts);
        await app.StartAsync();
        using var client = new HttpClient(new HttpClientHandler { UseProxy = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        var payload = new { outgoing.Account, Token = outgoing.AuthToken };

        client.DefaultRequestHeaders.Add("Origin", "https://other.example.test");
        using var rejected = await client.PostAsJsonAsync(AuthPath + "/logout", payload);
        Assert.Equal(HttpStatusCode.Forbidden, rejected.StatusCode);
        Assert.True(_accounts.Authenticate(outgoing.Account, null, outgoing.AuthToken).Success);

        client.DefaultRequestHeaders.Remove("Origin");
        client.DefaultRequestHeaders.Add("Origin", Origin);
        using var first = await client.PostAsJsonAsync(AuthPath + "/logout", payload);
        using var repeated = await client.PostAsJsonAsync(AuthPath + "/logout", payload);
        Assert.Equal(HttpStatusCode.NoContent, first.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, repeated.StatusCode);
        Assert.False(_accounts.Authenticate(outgoing.Account, null, outgoing.AuthToken).Success);
        Assert.True(_accounts.Authenticate(outgoing.Account, null, other.AuthToken).Success);
        Assert.True(_accounts.Authenticate(outgoing.Account, "valid-password", null).Success);
    }

    [Theory]
    [InlineData("CN")]
    [InlineData("JP")]
    [InlineData(null)]
    public async Task 各地区均可验证邮箱且已有Google账号可继续登录(string? country)
    {
        SeedExistingGoogleAccount("google-fixture");
        var options = new InternationalAuthOptions(Scope, new Uri(Origin),
            new InternationalSmtpOptions("smtp.example.test", 587, "test", "test", "mail@example.test"),
            new InternationalGoogleOptions("test-client", "test-secret"));
        var builder = WebApplication.CreateSlimBuilder([]);
        builder.Logging.ClearProviders();
        builder.WebHost.UseKestrel(server => server.Listen(IPAddress.Loopback, 0));
        builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
        InternationalAuthEndpoints.ConfigureServices(builder.Services, options, _accounts);
        using var google = new HttpClient(new FakeGoogleEndpoint());
        builder.Services.Configure<OAuthOptions>(InternationalAuthEndpoints.GoogleScheme, settings => settings.Backchannel = google);
        await using var app = builder.Build();
        app.UseRouting();
        string? emailedLink = null;
        InternationalAuthEndpoints.Map(app, options, _accounts, (_, message, _) =>
        {
            Assert.Equal("player@example.test", Assert.Single(message.To).Address);
            emailedLink = message.Body.TrimEnd().Split('\n')[^1];
            Assert.StartsWith(Origin + "/home#verify-email=", emailedLink);
            return Task.CompletedTask;
        });
        await app.StartAsync();
        using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false })
        {
            BaseAddress = new Uri(app.Urls.Single()),
        };
        client.DefaultRequestHeaders.Add("Origin", Origin);
        if (country is not null)
        {
            client.DefaultRequestHeaders.Add("X-GrandUMI-Country", country);
            client.DefaultRequestHeaders.Add("X-GrandUMI-Proxy-Peer", "173.245.48.2");
            client.DefaultRequestHeaders.Add("X-GrandUMI-Client-IP", "198.51.100.25");
        }
        var status = await client.GetFromJsonAsync<JsonElement>(AuthPath + "/status");
        Assert.True(status.GetProperty("email").GetBoolean());
        Assert.True(status.GetProperty("canEnroll").GetBoolean());
        Assert.False(status.GetProperty("qqWhitelistRequired").GetBoolean());
        using var sent = await client.PostAsJsonAsync(AuthPath + "/email/start", new { email = "player@example.test" });
        Assert.Equal(HttpStatusCode.NoContent, sent.StatusCode);
        var token = new Uri(Assert.IsType<string>(emailedLink)).Fragment["#verify-email=".Length..];
        using var complete = await client.PostAsJsonAsync(AuthPath + "/email/complete",
            new { token, account = "EmailPlayer", password = "valid-password" });
        Assert.Equal(HttpStatusCode.OK, complete.StatusCode);
        var emailSession = (await complete.Content.ReadFromJsonAsync<InternationalSession>())!;

        using var start = await client.GetAsync(AuthPath + "/google/start");
        Assert.Equal(HttpStatusCode.Redirect, start.StatusCode);
        var query = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(start.Headers.Location!.Query);
        Assert.Equal(Origin + AuthPath + "/google/callback", query["redirect_uri"].ToString());
        Assert.Equal("S256", query["code_challenge_method"].ToString());
        var callback = AuthPath + "/google/callback?code=fixture-code&state=" + Uri.EscapeDataString(query["state"].ToString());
        using var noCookie = await client.GetAsync(callback);
        Assert.Equal("/home#google=failed", noCookie.Headers.Location!.OriginalString);
        using var callbackRequest = new HttpRequestMessage(HttpMethod.Get, callback);
        callbackRequest.Headers.Add("Cookie", ResponseCookie(start, ".AspNetCore.Correlation."));
        using var authorized = await client.SendAsync(callbackRequest);
        Assert.Equal("/home#google=complete", authorized.Headers.Location!.OriginalString);
        var googleCookie = ResponseCookie(authorized, "__Host-GrandUMIGoogle=");
        Assert.DoesNotContain("fixture-code", googleCookie, StringComparison.Ordinal);
        using var redeem = new HttpRequestMessage(HttpMethod.Post, AuthPath + "/google/complete");
        redeem.Headers.Add("Cookie", googleCookie);
        using var redeemed = await client.SendAsync(redeem);
        var googleSession = (await redeemed.Content.ReadFromJsonAsync<InternationalSession>())!;
        Assert.Equal(HttpStatusCode.OK, redeemed.StatusCode);
        Assert.True(_accounts.Authenticate(emailSession.Account, null, emailSession.AuthToken).Success);
        Assert.True(_accounts.Authenticate(googleSession.Account, null, googleSession.AuthToken).Success);

        var access = new QqAccessStore(_database, internationalScope: Scope);
        Assert.Equal(2, access.ExecuteNewGameAdmission([emailSession.Account, googleSession.Account], () => 2));
    }

    [Fact]
    public void 绑定QQ邮箱沿用原账号凭证且改绑后旧地址失效()
    {
        const string email = "12345@qq.com";
        var access = new QqAccessStore(_database, requiresWhitelist: false);
        Assert.True(_accounts.Authenticate("Mainland", "valid-password", null).Success);
        var pending = _accounts.BeginInternationalEmailRegistration(Scope, "12345@QQ.COM")!.VerificationToken!;
        var binding = access.AdminUpdateBinding("释迦", "Mainland", "set", "12345", 0, Guid.NewGuid().ToString("N"));

        var login = SignInByEmail("12345@QQ.COM", "valid-password");
        Assert.True(login.Success);
        Assert.Equal("Mainland", login.Account);
        var wrongPassword = SignInByEmail(email, "wrong-password");
        Assert.False(wrongPassword.Success);
        Assert.Equal(email, wrongPassword.Account);
        var notice = Assert.IsType<RegistrationMail>(_accounts.BeginInternationalEmailRegistration("other", "12345@QQ.COM"));
        Assert.Null(notice.VerificationToken);
        Assert.Throws<PlayerDataValidationException>(() =>
            _accounts.RegisterInternationalEmail(Scope, pending, "Duplicate", "valid-password"));

        access.AdminUpdateBinding("释迦", "Mainland", "set", "23456", binding.Revision, Guid.NewGuid().ToString("N"));
        Assert.False(SignInByEmail(email, "valid-password").Success);
        Assert.Equal("Mainland", SignInByEmail("23456@qq.com", "valid-password").Account);
        Assert.False(_accounts.Authenticate("Mainland", null, login.AuthToken).Success);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task 已绑定QQ和已注册邮箱收到登录指引且发送失败后可以重试(bool legacyQq)
    {
        const string email = "12345@qq.com";
        const string password = "original-password";
        if (legacyQq)
        {
            Assert.True(_accounts.Authenticate("Mainland", password, null).Success);
            new QqAccessStore(_database, requiresWhitelist: false)
                .AdminUpdateBinding("释迦", "Mainland", "set", "12345", 0, Guid.NewGuid().ToString("N"));
        }
        else
        {
            var mail = _accounts.BeginInternationalEmailRegistration(Scope, email.ToUpperInvariant())!;
            _accounts.RegisterInternationalEmail(Scope, mail.VerificationToken!, "Registered", password);
        }

        var options = new InternationalAuthOptions(Scope, new Uri(Origin),
            new InternationalSmtpOptions("smtp.example.test", 587, "test", "test", "mail@example.test"), null);
        var builder = WebApplication.CreateSlimBuilder([]);
        builder.Logging.ClearProviders();
        builder.WebHost.UseKestrel(server => server.Listen(IPAddress.Loopback, 0));
        InternationalAuthEndpoints.ConfigureServices(builder.Services, options, _accounts);
        await using var app = builder.Build();
        app.UseRouting();
        var attempts = 0;
        InternationalAuthEndpoints.Map(app, options, _accounts, (_, message, _) =>
        {
            Assert.Equal(email, Assert.Single(message.To).Address);
            Assert.Contains(Origin + "/home#sign-in", message.Body);
            Assert.Contains(Origin + "/recover", message.Body);
            Assert.DoesNotContain("verify-email=", message.Body);
            Assert.DoesNotContain("reset-password=", message.Body);
            if (Interlocked.Increment(ref attempts) == 1) throw new System.Net.Mail.SmtpException("模拟投递失败");
            return Task.CompletedTask;
        });
        await app.StartAsync();
        using var client = new HttpClient(new HttpClientHandler { UseProxy = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        client.DefaultRequestHeaders.Add("Origin", Origin);
        Task<HttpResponseMessage> RequestMail() => client.PostAsJsonAsync(AuthPath + "/email/start", new { email });
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await RequestMail()).StatusCode);
        var concurrent = await Task.WhenAll(RequestMail(), RequestMail());
        Assert.All(concurrent, response => Assert.Equal(HttpStatusCode.NoContent, response.StatusCode));
        Assert.Equal(2, attempts);
        Assert.True(SignInByEmail(email, password).Success);
    }

    [Fact]
    public void 同一邮箱已注册时保留当前环境的注册账号且不会重置另一个QQ账号()
    {
        const string email = "12345@QQ.COM";
        var registration = _accounts.BeginInternationalEmailRegistration(Scope, email)!.VerificationToken!;
        _accounts.RegisterInternationalEmail(Scope, registration, "Registered", "registered-password");
        Assert.True(_accounts.Authenticate("Mainland", "legacy-password", null).Success);
        var access = new QqAccessStore(_database, requiresWhitelist: false);
        access.AdminUpdateBinding("释迦", "Mainland", "set", "12345", 0, Guid.NewGuid().ToString("N"));

        Assert.True(SignInByEmail(email, "registered-password").Success);
        Assert.False(SignInByEmail(email, "legacy-password").Success);
        Assert.Equal("Mainland", _accounts.ResolveSignInAccount(email, "other"));

        var recovery = Assert.IsType<RecoveryMail>(_accounts.BeginPasswordRecovery(Scope, email));
        _accounts.CompletePasswordRecovery(Scope, recovery.Token, "updated-password");
        Assert.Equal("Registered", SignInByEmail(email, "updated-password").Account);
        Assert.True(_accounts.Authenticate("Mainland", "legacy-password", null).Success);
    }

    private AccountAuthenticationResult SignInByEmail(string email, string password)
        => _accounts.Authenticate(email, password, null, AccountAuthenticationIntent.SignIn,
            allowUnverifiedAccountClaim: false, signInScope: Scope);

    [Fact]
    public void 旧QQ只能用绑定邮箱验证且改绑和修改密码会废止旧链接()
    {
        var access = new QqAccessStore(_database, ["释迦"]);
        access.Initialize();
        access.Import("释迦", "[\"12345\",\"23456\"]");
        var previous = _accounts.Authenticate("Mainland", "valid-password", null);
        Assert.True(access.EvaluateLogin("Mainland", "12345").Allowed);
        Assert.Null(_accounts.BeginPasswordRecovery(Scope, "23456"));
        var mail = Assert.IsType<RecoveryMail>(_accounts.BeginPasswordRecovery(Scope, "12345@qq.com"));
        Assert.Equal("12345@qq.com", mail.Address);
        Assert.Null(_accounts.BeginPasswordRecovery(Scope, "12345"));
        Assert.Throws<PlayerDataValidationException>(() => _accounts.CompletePasswordRecovery("other", mail.Token, "new-password"));
        Assert.Throws<PlayerDataValidationException>(() => _accounts.RegisterInternationalEmail(Scope, mail.Token, "Copy", "new-password"));
        Assert.Throws<PlayerDataValidationException>(() => _accounts.CompletePasswordRecovery(Scope, mail.Token, "short"));
        using var connection = _database.OpenConnection();
        using var change = connection.CreateCommand();
        change.CommandText = "UPDATE shared_account_qq_bindings SET qq='23456', revision=revision+1 WHERE account_key='MAINLAND'";
        Assert.Equal(1, change.ExecuteNonQuery());
        Assert.Throws<PlayerDataValidationException>(() => _accounts.CompletePasswordRecovery(Scope, mail.Token, "new-password"));
        _accounts.CancelPasswordRecovery(Scope, mail.Token);
        var next = _accounts.BeginPasswordRecovery(Scope, "23456")!;
        Assert.True(_accounts.ChangePassword("Mainland", "valid-password", "different-password").Success);
        Assert.Throws<PlayerDataValidationException>(() => _accounts.CompletePasswordRecovery(Scope, next.Token, "new-password"));
        var final = _accounts.BeginPasswordRecovery(Scope, "23456")!;
        _accounts.CompletePasswordRecovery(Scope, final.Token, "new-password");
        Assert.False(_accounts.Authenticate("Mainland", "different-password", null).Success);
        Assert.True(_accounts.Authenticate("Mainland", "new-password", null).Success);
    }

    [Fact]
    public async Task 邮箱找回验证链接一次有效且新密码无需QQ即可开局()
    {
        const string email = "RECOVERY@EXAMPLE.TEST";
        var registration = _accounts.BeginInternationalEmailRegistration(Scope, email)!.VerificationToken!;
        var previous = _accounts.RegisterInternationalEmail(Scope, registration, "RecoveryUser", "old-password");
        var options = new InternationalAuthOptions(Scope, new Uri(Origin),
            new InternationalSmtpOptions("smtp.example.test", 587, "test", "test", "mail@example.test"), null);
        var builder = WebApplication.CreateSlimBuilder([]);
        builder.Logging.ClearProviders();
        builder.WebHost.UseKestrel(server => server.Listen(IPAddress.Loopback, 0));
        InternationalAuthEndpoints.ConfigureServices(builder.Services, options, _accounts);
        await using var app = builder.Build();
        app.UseRouting();
        string? token = null;
        InternationalAuthEndpoints.Map(app, options, _accounts, (_, message, _) =>
        {
            Assert.Equal(email, Assert.Single(message.To).Address);
            var link = message.Body.TrimEnd().Split('\n')[^1];
            Assert.StartsWith(Origin + "/recover#reset-password=", link);
            token = new Uri(link).Fragment["#reset-password=".Length..];
            return Task.CompletedTask;
        });
        await app.StartAsync();
        using var client = new HttpClient(new HttpClientHandler { UseProxy = false }) { BaseAddress = new Uri(app.Urls.Single()) };
        const string start = AuthPath + "/recovery/start";
        const string complete = AuthPath + "/recovery/complete";
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync(start, new { contact = email })).StatusCode);
        client.DefaultRequestHeaders.Add("Origin", Origin);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync(start, new { contact = "never@example.test" })).StatusCode);
        Assert.Null(token);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync(start, new { contact = email.ToLowerInvariant() })).StatusCode);
        Assert.NotNull(token);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync(complete, new { token = registration, password = "new-password" })).StatusCode);
        var attempts = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ =>
            client.PostAsJsonAsync(complete, new { token, password = "new-password" })));
        Assert.Single(attempts, r => r.StatusCode == HttpStatusCode.NoContent);
        Assert.Single(attempts, r => r.StatusCode == HttpStatusCode.BadRequest);
        Assert.False(_accounts.Authenticate(previous.Account, null, previous.AuthToken).Success);
        Assert.False(_accounts.Authenticate(previous.Account, "old-password", null).Success);
        Assert.True(_accounts.Authenticate(previous.Account, "new-password", null).Success);
        var access = new QqAccessStore(_database, internationalScope: Scope);
        Assert.True(access.EvaluateLogin(previous.Account, null).Allowed);
        Assert.True(access.CheckNewGameAccess(previous.Account).Allowed);
        var expired = _accounts.BeginPasswordRecovery(Scope, email)!;
        using var connection = _database.OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE shared_password_recovery SET expires_at=0";
        Assert.Equal(1, command.ExecuteNonQuery());
        Assert.Throws<PlayerDataValidationException>(() => _accounts.CompletePasswordRecovery(Scope, expired.Token, "unused-password"));
    }

    private void SeedExistingGoogleAccount(string subject)
    {
        var token = _accounts.BeginInternationalEmailRegistration(Scope, "GOOGLE@EXAMPLE.TEST")!.VerificationToken!;
        _accounts.RegisterInternationalEmail(Scope, token, "ExistingGoogle", Guid.NewGuid().ToString("N"));
        using var connection = _database.OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE shared_international_accounts SET google_subject=$subject WHERE account_key='EXISTINGGOOGLE'";
        command.Parameters.AddWithValue("$subject", subject);
        Assert.Equal(1, command.ExecuteNonQuery());
    }

    private static string ResponseCookie(HttpResponseMessage response, string prefix)
        => response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith(prefix, StringComparison.Ordinal)).Split(';')[0];

    private sealed class FakeGoogleEndpoint : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (request.RequestUri!.Host == "oauth2.googleapis.com")
            {
                Assert.Contains("code_verifier=", await request.Content!.ReadAsStringAsync(cancellationToken));
                return Json(new { access_token = "fixture-access-token", token_type = "Bearer" });
            }
            Assert.Equal("openidconnect.googleapis.com", request.RequestUri.Host);
            Assert.Equal("fixture-access-token", request.Headers.Authorization?.Parameter);
            return Json(new { sub = "google-fixture", email = "google@example.test", email_verified = true });
        }

        private static HttpResponseMessage Json<T>(T data)
            => new(HttpStatusCode.OK) { Content = JsonContent.Create(data) };
    }

    public void Dispose()
    {
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        if (Directory.Exists(_directory)) Directory.Delete(_directory, recursive: true);
    }
}
