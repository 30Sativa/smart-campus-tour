using MediatR;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.Invitations.Commands.AccessTour;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api/student/tours/{tourId:guid}")]
public sealed class StudentAccessController(ISender sender, IConfiguration configuration) : ControllerBase
{
    public sealed record JoinRequest(string AccessCode);

    [HttpPost("join")]
    [EnableRateLimiting(ApiRateLimitPolicies.InvitationJoin)]
    public Task<ActionResult<BaseResponse<StudentTourInfo?>>> Join(Guid tourId, JoinRequest request, CancellationToken ct) =>
        AccessAsync(tourId, "join", request.AccessCode, ct);

    [HttpPost("session")]
    public Task<ActionResult<BaseResponse<StudentTourInfo?>>> Session(Guid tourId, CancellationToken ct) =>
        AccessAsync(tourId, "session", null, ct);

    [HttpPost("leave")]
    public Task<ActionResult<BaseResponse<StudentTourInfo?>>> Leave(Guid tourId, CancellationToken ct) =>
        AccessAsync(tourId, "leave", null, ct);

    private async Task<ActionResult<BaseResponse<StudentTourInfo?>>> AccessAsync(Guid tourId, string operation, string? code, CancellationToken ct)
    {
        StudentSessionCookie.EnsureAllowedOrigin(Request, configuration);
        var name = StudentSessionCookie.Name(tourId);
        var deviceName = StudentSessionCookie.DeviceName(tourId);
        var options = new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = SameSiteMode.None,
            Path = $"/api/student/tours/{tourId:D}",
            IsEssential = true
        };
        // Register before dispatch: exception middleware may clear existing headers.
        if (operation == "leave")
            Response.OnStarting(() => { Response.Cookies.Delete(name, options); return Task.CompletedTask; });
        var result = await sender.Send(new AccessTourCommand(tourId, operation, code, Request.Cookies[name], Request.Cookies[deviceName],
            HttpContext.Connection.RemoteIpAddress?.ToString()), ct);
        if (operation != "leave" && result.Token is not null)
        {
            options.Expires = result.Info!.InvitationExpiresAt;
            Response.Cookies.Append(name, result.Token, options);
        }
        if (operation != "leave" && result.DeviceToken is not null)
        {
            options.Expires = result.Info!.InvitationExpiresAt;
            Response.Cookies.Append(deviceName, result.DeviceToken, options);
        }
        Response.Headers.CacheControl = "no-store";
        return Ok(BaseResponse.Ok(result.Info, "OK"));
    }
}
