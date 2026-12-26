using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Controllers.Contracts;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Auth;
using SmartCampus.Application.Features.Auth.Commands.Login;
using SmartCampus.Application.Features.Auth.Commands.Logout;
using SmartCampus.Application.Features.Auth.Commands.LogoutAll;
using SmartCampus.Application.Features.Auth.Queries.Refresh;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api/auth")]
public sealed class AuthController(ISender sender, IConfiguration configuration) : ControllerBase
{
    private const string RefreshCookieName = "campustour.refresh";

    [AllowAnonymous]
    [HttpPost("login")]
    [EnableRateLimiting(ApiRateLimitPolicies.AccountLogin)]
    public async Task<ActionResult<AuthResponse>> Login(
        LoginRequest request,
        CancellationToken cancellationToken)
    {
        CookieRequestOrigin.EnsureAllowed(Request, configuration);
        var session = await sender.Send(
            new LoginCommand(request.Username, request.Password),
            cancellationToken);

        SetRefreshCookie(session.RefreshToken, session.RefreshTokenExpiresAt);
        return Ok(ToResponse(session));
    }

    [AllowAnonymous]
    [HttpPost("refresh")]
    public async Task<ActionResult<AuthResponse>> Refresh(CancellationToken cancellationToken)
    {
        CookieRequestOrigin.EnsureAllowed(Request, configuration);
        var presentedCookie = Request.Cookies[RefreshCookieName];
        try
        {
            var session = await sender.Send(
                new RefreshSessionQuery(presentedCookie),
                cancellationToken);

            SetRefreshCookie(session.RefreshToken, session.RefreshTokenExpiresAt);
            return Ok(ToResponse(session));
        }
        catch (UnauthorizedException)
        {
            if (!string.IsNullOrEmpty(presentedCookie)) ClearRefreshCookie();
            throw;
        }
        catch (ForbiddenException)
        {
            if (!string.IsNullOrEmpty(presentedCookie)) ClearRefreshCookie();
            throw;
        }
    }

    [AllowAnonymous]
    [HttpPost("logout")]
    public async Task<IActionResult> Logout(CancellationToken cancellationToken)
    {
        CookieRequestOrigin.EnsureAllowed(Request, configuration);
        try
        {
            await sender.Send(
                new LogoutCommand(Request.Cookies[RefreshCookieName]),
                cancellationToken);
        }
        finally
        {
            ClearRefreshCookie();
        }

        return NoContent();
    }

    [Authorize]
    [HttpPost("logout-all")]
    public async Task<IActionResult> LogoutAll(CancellationToken cancellationToken)
    {
        CookieRequestOrigin.EnsureAllowed(Request, configuration);
        await sender.Send(new LogoutAllCommand(User.GetRequiredUserId()), cancellationToken);
        ClearRefreshCookie();
        return NoContent();
    }

    private SameSiteMode ResolveRefreshCookieSameSite() =>
        Request.Headers["Sec-Fetch-Site"].ToString() is "same-site" or "same-origin"
            ? SameSiteMode.Lax
            : SameSiteMode.None;

    private CookieOptions CreateRefreshCookieOptions(SameSiteMode sameSite, DateTimeOffset? expiresAt = null) =>
        new()
        {
            HttpOnly = true,
            Secure = true,
            SameSite = sameSite,
            Path = "/api/auth",
            Expires = expiresAt,
            IsEssential = true
        };

    private void SetRefreshCookie(string refreshToken, DateTimeOffset expiresAt) =>
        Response.Cookies.Append(
            RefreshCookieName,
            refreshToken,
            CreateRefreshCookieOptions(ResolveRefreshCookieSameSite(), expiresAt));

    private void ClearRefreshCookie()
    {
        var sameSite = ResolveRefreshCookieSameSite();
        Response.OnStarting(state =>
        {
            var (response, cookieSameSite) = ((HttpResponse, SameSiteMode))state;
            response.Cookies.Delete(
                RefreshCookieName,
                new CookieOptions
                {
                    HttpOnly = true,
                    Secure = true,
                    SameSite = cookieSameSite,
                    Path = "/api/auth",
                    IsEssential = true
                });
            return Task.CompletedTask;
        }, (Response, sameSite));
    }

    private static AuthResponse ToResponse(AuthSessionResult session) =>
        new(session.AccessToken, session.UserId, session.Username, session.Role);
}
