using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.Invitations.Commands.ManageInvitation;
using SmartCampus.Application.Features.Invitations.Commands.ReissueRequest;
using SmartCampus.Application.Features.Invitations.Commands.ResendRequest;
using SmartCampus.Application.Features.Invitations.Models;
using SmartCampus.Application.Features.Invitations.Queries.GetInvitations;
using SmartCampus.Application.Features.Invitations.Queries.GetReissueRequests;
using SmartCampus.Application.Features.Invitations.Queries.GetResendRequests;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Authorize(Roles = ApplicationRoles.Staff + "," + ApplicationRoles.Representative)]
[Route("api/staff/manage/registrations/{registrationId:guid}/invitations")]
[Route("api/registrations/{registrationId:guid}/invitations")]
public sealed class InvitationsController(ISender sender) : ControllerBase
{
    private Guid? Owner => User.IsInRole(ApplicationRoles.Staff) ? null : User.GetRequiredUserId();
    [HttpGet]
    public async Task<ActionResult<BaseResponse<InvitationDetails>>> Get(Guid registrationId, CancellationToken ct) =>
        Ok(new BaseResponse<InvitationDetails> { Success = true, Message = "OK",
            Data = await sender.Send(new GetInvitationsQuery(registrationId, Owner), ct) });
    [HttpPost("issue")]
    public Task<ActionResult<BaseResponse<object?>>> Issue(Guid registrationId, InvitationRequest request, CancellationToken ct) =>
        Mutate(registrationId, null, "issue", request, ct);
    [HttpPost("{invitationId:guid}/resend")]
    public Task<ActionResult<BaseResponse<object?>>> Resend(Guid registrationId, Guid invitationId, InvitationRequest request, CancellationToken ct) =>
        Mutate(registrationId, invitationId, "resend", request, ct);
    [HttpPost("{invitationId:guid}/reissue")]
    public Task<ActionResult<BaseResponse<object?>>> Reissue(Guid registrationId, Guid invitationId, InvitationRequest request, CancellationToken ct) =>
        Mutate(registrationId, invitationId, "reissue", request, ct);
    [HttpPost("{invitationId:guid}/revoke")]
    public Task<ActionResult<BaseResponse<object?>>> Revoke(Guid registrationId, Guid invitationId, InvitationRequest request, CancellationToken ct) =>
        Mutate(registrationId, invitationId, "revoke", request, ct);
    [HttpPost("{invitationId:guid}/reissue-request")]
    public Task<ActionResult<BaseResponse<object?>>> RequestReissue(Guid registrationId, Guid invitationId, ReissueRequestInput request, CancellationToken ct) =>
        Decide(registrationId, invitationId, reject: false, request, ct);
    [HttpPost("{invitationId:guid}/reissue-request/reject")]
    public Task<ActionResult<BaseResponse<object?>>> RejectReissueRequest(Guid registrationId, Guid invitationId, ReissueRequestInput request, CancellationToken ct) =>
        Decide(registrationId, invitationId, reject: true, request, ct);
    [HttpGet("~/api/staff/manage/invitation-reissue-requests")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<ReissueRequestItem>>>> ReissueRequests(CancellationToken ct) =>
        Ok(new BaseResponse<IReadOnlyList<ReissueRequestItem>> { Success = true, Message = "OK",
            Data = await sender.Send(new GetReissueRequestsQuery(), ct) });
    [HttpPost("{invitationId:guid}/resend-request")]
    public Task<ActionResult<BaseResponse<object?>>> RequestResend(Guid registrationId, Guid invitationId, ResendRequestInput request, CancellationToken ct) =>
        DecideResend(registrationId, invitationId, reject: false, request, ct);
    [HttpPost("{invitationId:guid}/resend-request/reject")]
    public Task<ActionResult<BaseResponse<object?>>> RejectResendRequest(Guid registrationId, Guid invitationId, ResendRequestInput request, CancellationToken ct) =>
        DecideResend(registrationId, invitationId, reject: true, request, ct);
    [HttpGet("~/api/staff/manage/invitation-resend-requests")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<ResendRequestItem>>>> ResendRequests(CancellationToken ct) =>
        Ok(new BaseResponse<IReadOnlyList<ResendRequestItem>> { Success = true, Message = "OK",
            Data = await sender.Send(new GetResendRequestsQuery(), ct) });
    private async Task<ActionResult<BaseResponse<object?>>> DecideResend(Guid registrationId, Guid invitationId, bool reject,
        ResendRequestInput request, CancellationToken ct)
    {
        await sender.Send(new ResendRequestCommand(registrationId, invitationId, User.GetRequiredUserId(), Owner, reject, request), ct);
        return Ok(new BaseResponse<object?> { Success = true, Message = "OK", Data = null });
    }
    private async Task<ActionResult<BaseResponse<object?>>> Decide(Guid registrationId, Guid invitationId, bool reject,
        ReissueRequestInput request, CancellationToken ct)
    {
        await sender.Send(new ReissueRequestCommand(registrationId, invitationId, User.GetRequiredUserId(), Owner, reject, request), ct);
        return Ok(new BaseResponse<object?> { Success = true, Message = "OK", Data = null });
    }
    private async Task<ActionResult<BaseResponse<object?>>> Mutate(Guid registrationId, Guid? invitationId,
        string operation, InvitationRequest request, CancellationToken ct)
    {
        await sender.Send(new ManageInvitationCommand(registrationId, invitationId, User.GetRequiredUserId(), Owner, operation, request), ct);
        return Ok(new BaseResponse<object?> { Success = true, Message = "OK", Data = null });
    }
}
