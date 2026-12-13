using System.IdentityModel.Tokens.Jwt;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Auth;
using SmartCampus.Application.Features.Auth.Commands.Login;
using SmartCampus.Application.Features.Auth.Commands.Logout;
using SmartCampus.Application.Features.Auth.Commands.LogoutAll;
using SmartCampus.Application.Features.Auth.Queries.Refresh;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Authentication.Jwt;

namespace SmartCampus.IntegrationTests;

public sealed class AuthSessionRefreshTests
{
    private const string SigningKey = "unit-test-jwt-signing-key-at-least-32-bytes-long";

    private static (
        AdvanceableTimeProvider Clock,
        JwtTokenSettings JwtSettings,
        JwtAuthTokenService TokenService,
        LoginCommandHandler LoginHandler,
        RefreshSessionQueryHandler RefreshHandler,
        LogoutCommandHandler LogoutHandler,
        LogoutAllCommandHandler LogoutAllHandler,
        User User) CreateFixture(DateTimeOffset start)
    {
        var clock = new AdvanceableTimeProvider(start);
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Authentication:Jwt:Issuer"] = "SmartCampus.Api",
                ["Authentication:Jwt:Audience"] = "SmartCampus.Web",
                ["Authentication:Jwt:SigningKey"] = SigningKey
            })
            .Build();
        var jwtSettings = new JwtTokenSettings(configuration);
        var tokenService = new JwtAuthTokenService(jwtSettings);
        var user = new User
        {
            Id = Guid.NewGuid(),
            Username = "tech.staff",
            NormalizedUsername = "TECH.STAFF",
            PasswordHash = "hash",
            IsActive = true,
            UserRoles = [new UserRole { Role = "TECHNICAL_STAFF" }]
        };
        var repository = new InMemoryAuthRepository(user);
        return (
            clock,
            jwtSettings,
            tokenService,
            new LoginCommandHandler(
                repository,
                new AlwaysValidPasswordHasher(),
                new UpperCaseNormalizer(),
                tokenService,
                clock,
                new LoginAttemptGate(clock)),
            new RefreshSessionQueryHandler(repository, tokenService, clock),
            new LogoutCommandHandler(repository, tokenService, clock),
            new LogoutAllCommandHandler(repository, clock),
            user);
    }

    private static TokenValidationParameters CreateValidationParameters(JwtTokenSettings jwtSettings, AdvanceableTimeProvider clock)
    {
        var validationParameters = jwtSettings.CreateValidationParameters();
        validationParameters.ClockSkew = TimeSpan.Zero;
        validationParameters.LifetimeValidator = (notBefore, expires, _, _) =>
        {
            var nowUtc = clock.GetUtcNow().UtcDateTime;
            return (notBefore is null || notBefore <= nowUtc) && (expires is null || expires > nowUtc);
        };
        return validationParameters;
    }

    [Fact]
    public async Task RefreshAfter16Minutes_ReplacesExpired15MinuteAccessTokenWithValidNewToken()
    {
        var start = new DateTimeOffset(2026, 12, 11, 8, 0, 0, TimeSpan.Zero);
        var (clock, jwtSettings, _, loginHandler, refreshHandler, _, _, _) = CreateFixture(start);
        var initialSession = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);

        var handler = new JwtSecurityTokenHandler { MapInboundClaims = false };
        var validationParameters = CreateValidationParameters(jwtSettings, clock);

        handler.ValidateToken(initialSession.AccessToken, validationParameters, out var initialJwt);
        Assert.Equal(start.AddMinutes(15).UtcDateTime, initialJwt.ValidTo);

        clock.Advance(TimeSpan.FromMinutes(16));
        Assert.Throws<SecurityTokenInvalidLifetimeException>(() =>
            handler.ValidateToken(initialSession.AccessToken, validationParameters, out _));

        var refreshedSession = await refreshHandler.Handle(
            new RefreshSessionQuery(initialSession.RefreshToken),
            CancellationToken.None);

        Assert.NotEqual(initialSession.AccessToken, refreshedSession.AccessToken);
        Assert.Equal(initialSession.RefreshToken, refreshedSession.RefreshToken);
        handler.ValidateToken(refreshedSession.AccessToken, validationParameters, out var refreshedJwt);
        Assert.Equal(start.AddMinutes(31).UtcDateTime, refreshedJwt.ValidTo);
    }

    [Fact]
    public async Task TwoDevices_BothRefreshAfter16Minutes_AndStillWork()
    {
        var start = new DateTimeOffset(2026, 12, 11, 8, 0, 0, TimeSpan.Zero);
        var (clock, jwtSettings, _, loginHandler, refreshHandler, _, _, _) = CreateFixture(start);
        var laptop = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);
        clock.Advance(TimeSpan.FromSeconds(5));
        var phone = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);

        var handler = new JwtSecurityTokenHandler { MapInboundClaims = false };
        var validationParameters = CreateValidationParameters(jwtSettings, clock);

        clock.Advance(TimeSpan.FromMinutes(16));
        Assert.Throws<SecurityTokenInvalidLifetimeException>(() =>
            handler.ValidateToken(laptop.AccessToken, validationParameters, out _));
        Assert.Throws<SecurityTokenInvalidLifetimeException>(() =>
            handler.ValidateToken(phone.AccessToken, validationParameters, out _));

        var refreshedLaptop = await refreshHandler.Handle(new RefreshSessionQuery(laptop.RefreshToken), CancellationToken.None);
        var refreshedPhone = await refreshHandler.Handle(new RefreshSessionQuery(phone.RefreshToken), CancellationToken.None);

        Assert.Equal(laptop.RefreshToken, refreshedLaptop.RefreshToken);
        Assert.Equal(phone.RefreshToken, refreshedPhone.RefreshToken);
        handler.ValidateToken(refreshedLaptop.AccessToken, validationParameters, out var laptopJwt);
        handler.ValidateToken(refreshedPhone.AccessToken, validationParameters, out var phoneJwt);
        Assert.Equal(clock.GetUtcNow().AddMinutes(15).UtcDateTime, laptopJwt.ValidTo);
        Assert.Equal(clock.GetUtcNow().AddMinutes(15).UtcDateTime, phoneJwt.ValidTo);
    }

    [Fact]
    public async Task FourthLogin_RevokesOldestSession_WhileSessions2To4StayValid()
    {
        var start = new DateTimeOffset(2026, 12, 11, 8, 0, 0, TimeSpan.Zero);
        var (clock, _, _, loginHandler, refreshHandler, _, _, _) = CreateFixture(start);

        var session1 = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);
        clock.Advance(TimeSpan.FromSeconds(1));
        var session2 = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);
        clock.Advance(TimeSpan.FromSeconds(1));
        var session3 = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);
        clock.Advance(TimeSpan.FromSeconds(1));
        var session4 = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);

        await Assert.ThrowsAsync<UnauthorizedException>(() =>
            refreshHandler.Handle(new RefreshSessionQuery(session1.RefreshToken), CancellationToken.None));
        foreach (var live in new[] { session2, session3, session4 })
        {
            var refreshed = await refreshHandler.Handle(new RefreshSessionQuery(live.RefreshToken), CancellationToken.None);
            Assert.Equal(live.RefreshToken, refreshed.RefreshToken);
        }
    }

    [Fact]
    public async Task Logout_RevokesOnlyCurrentSession_WhileLogoutAll_RevokesEverySession()
    {
        var start = new DateTimeOffset(2026, 12, 11, 8, 0, 0, TimeSpan.Zero);
        var (clock, _, _, loginHandler, refreshHandler, logoutHandler, logoutAllHandler, user) = CreateFixture(start);

        var session1 = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);
        clock.Advance(TimeSpan.FromSeconds(1));
        var session2 = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);
        clock.Advance(TimeSpan.FromSeconds(1));
        var session3 = await loginHandler.Handle(new LoginCommand("tech.staff", "valid-password"), CancellationToken.None);

        await logoutHandler.Handle(new LogoutCommand(session1.RefreshToken), CancellationToken.None);
        await Assert.ThrowsAsync<UnauthorizedException>(() =>
            refreshHandler.Handle(new RefreshSessionQuery(session1.RefreshToken), CancellationToken.None));
        Assert.Equal(session2.RefreshToken, (await refreshHandler.Handle(new RefreshSessionQuery(session2.RefreshToken), CancellationToken.None)).RefreshToken);
        Assert.Equal(session3.RefreshToken, (await refreshHandler.Handle(new RefreshSessionQuery(session3.RefreshToken), CancellationToken.None)).RefreshToken);

        await logoutAllHandler.Handle(new LogoutAllCommand(user.Id), CancellationToken.None);
        await Assert.ThrowsAsync<UnauthorizedException>(() =>
            refreshHandler.Handle(new RefreshSessionQuery(session2.RefreshToken), CancellationToken.None));
        await Assert.ThrowsAsync<UnauthorizedException>(() =>
            refreshHandler.Handle(new RefreshSessionQuery(session3.RefreshToken), CancellationToken.None));
    }

    private sealed class AdvanceableTimeProvider(DateTimeOffset current) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => current;
        public void Advance(TimeSpan delta) => current = current.Add(delta);
    }

    private sealed class AlwaysValidPasswordHasher : IPasswordHasher
    {
        public string Hash(string password) => "hash";
        public bool Verify(string password, string passwordHash) => true;
    }

    private sealed class UpperCaseNormalizer : IUsernameNormalizer
    {
        public string Normalize(string username) => username.Trim().ToUpperInvariant();
    }

    private sealed class InMemoryAuthRepository(User user) : IAuthRepository
    {
        private readonly List<RefreshToken> tokens = [];

        public Task<User?> FindUserByNormalizedUsernameAsync(string normalizedUsername, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(user.NormalizedUsername == normalizedUsername ? user : null);

        public Task<User?> LockUserAsync(Guid userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<User?>(user.Id == userId ? user : null);

        public Task<RefreshToken?> FindRefreshTokenByHashAsync(byte[] tokenHash, CancellationToken cancellationToken = default) =>
            Task.FromResult(tokens.SingleOrDefault(t => t.TokenHash.SequenceEqual(tokenHash)));

        public Task<IReadOnlyList<RefreshToken>> ListUnrevokedRefreshTokensAsync(Guid userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<RefreshToken>>(tokens.Where(t => t.UserId == userId && t.RevokedAt is null).ToList());

        public void AddRefreshToken(RefreshToken refreshToken)
        {
            refreshToken.User = user;
            tokens.Add(refreshToken);
        }
    }
}
