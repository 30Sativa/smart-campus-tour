using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.MapPoi.Commands.ApprovePoiNarration;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiRevision;
using SmartCampus.Application.Features.MapPoi.Commands.DeletePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiNarration;
using SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.ReactivatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.ResubmitPoiSamePose;
using SmartCampus.Application.Features.MapPoi.Commands.RetirePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.SavePoiNarrationDraft;
using SmartCampus.Application.Features.MapPoi.Commands.SubmitPoiProposal;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiHistory;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiProposal;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiNarrations;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiProposals;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiScheduledTours;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiVerificationQueue;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api")]
public sealed class PoiProposalsController(ISender sender) : ControllerBase
{
    [HttpPost("staff/poi-proposals")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiProposalView>>> CreateProposal([FromBody] CreatePoiProposalRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new CreatePoiProposalCommand(User.GetRequiredUserId(), request), ct), "POI proposal created as draft."));

    [HttpGet("staff/poi-proposals")]
    [Authorize(Roles = ApiRolePolicies.StaffAndTechnical)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<PoiProposalView>>>> ListProposals([FromQuery] Guid? mapVersionId, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListPoiProposalsQuery(mapVersionId), ct), "POI proposals retrieved."));

    [HttpGet("staff/poi-proposals/{id:guid}")]
    [Authorize(Roles = ApiRolePolicies.StaffAndTechnical)]
    public async Task<ActionResult<BaseResponse<PoiProposalView>>> GetProposal(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetPoiProposalQuery(id), ct), "POI proposal retrieved."));

    [HttpGet("staff/poi-proposals/{id:guid}/history")]
    [Authorize(Roles = ApiRolePolicies.StaffAndTechnical)]
    public async Task<ActionResult<BaseResponse<PoiHistoryView>>> GetProposalHistory(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetPoiHistoryQuery(id), ct), "POI proposal history retrieved."));

    [HttpGet("staff/poi-proposals/{id:guid}/scheduled-tours")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<RouteScheduledTourView>>>> GetProposalScheduledTours(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListPoiScheduledToursQuery(id), ct), "Scheduled Tours stopping at this POI retrieved."));

    [HttpPut("staff/poi-proposals/{id:guid}/draft")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiProposalView>>> ReviseProposal(Guid id, [FromBody] CreatePoiRevisionRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new CreatePoiRevisionCommand(User.GetRequiredUserId(), id, request), ct), "POI proposal revision saved as draft."));

    [HttpPost("staff/poi-proposals/{id:guid}/submit")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiProposalView>>> SubmitProposal(Guid id, [FromBody] SubmitPoiProposalRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new SubmitPoiProposalCommand(User.GetRequiredUserId(), id, request), ct), "POI revision submitted for technical verification."));

    /// <summary>
    /// A FAIL caused by the robot: copy the current submitted revision unchanged into a new revision and submit it, so
    /// Technical Staff can check the same pose again. Same body, idempotency and response as <c>.../submit</c>.
    /// </summary>
    [HttpPost("staff/manage/pois/{id:guid}/resubmit-same-pose")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiProposalView>>> ResubmitSamePose(Guid id, [FromBody] SubmitPoiProposalRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ResubmitPoiSamePoseCommand(User.GetRequiredUserId(), id, request), ct), "POI resubmitted for technical verification at the same pose."));

    [HttpPost("staff/poi-proposals/{id:guid}/discard")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiProposalView>>> DiscardProposal(Guid id, [FromBody] DiscardPoiProposalRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new DiscardPoiProposalCommand(User.GetRequiredUserId(), id, request), ct), "POI proposal discarded; its history is kept."));

    /// <summary>
    /// ADR-0102: deletes a POI for good while no route (retired ones included) stops at it; 409 POI_IN_ROUTE otherwise,
    /// naming the routes in <c>errors.blockers</c>.
    /// </summary>
    [HttpDelete("staff/poi-proposals/{id:guid}")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<DeletePoiProposalResult>>> DeleteProposal(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new DeletePoiProposalCommand(User.GetRequiredUserId(), id), ct), "POI deleted."));

    [HttpPost("staff/poi-proposals/{id:guid}/retire")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiProposalView>>> RetireProposal(Guid id, [FromBody] ChangePoiProposalLifecycleRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new RetirePoiProposalCommand(User.GetRequiredUserId(), id, request), ct), "POI retired; saved routes and Tours are unchanged."));

    [HttpPost("staff/poi-proposals/{id:guid}/reactivate")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiProposalView>>> ReactivateProposal(Guid id, [FromBody] ChangePoiProposalLifecycleRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ReactivatePoiProposalCommand(User.GetRequiredUserId(), id, request), ct), "POI reactivated."));

    [HttpGet("staff/poi-proposals/{id:guid}/narrations")]
    [Authorize(Roles = ApiRolePolicies.StaffAndTechnical)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<PoiNarrationRevisionView>>>> ListNarrations(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListPoiNarrationsQuery(id), ct), "POI narration versions retrieved."));

    [HttpPut("staff/poi-proposals/{id:guid}/narrations/draft")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiNarrationRevisionView>>> SaveNarrationDraft(
        Guid id, [FromBody] SavePoiNarrationDraftRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new SavePoiNarrationDraftCommand(User.GetRequiredUserId(), id, request), ct), "POI narration draft saved."));

    [HttpPost("staff/poi-proposals/{id:guid}/narrations/{revisionNumber:int}/approve")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiNarrationRevisionView>>> ApproveNarration(
        Guid id, int revisionNumber, [FromBody] ChangePoiNarrationRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ApprovePoiNarrationCommand(User.GetRequiredUserId(), id, revisionNumber, request), ct), "POI narration approved."));

    [HttpPost("staff/poi-proposals/{id:guid}/narrations/{revisionNumber:int}/discard")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<ActionResult<BaseResponse<PoiNarrationRevisionView>>> DiscardNarration(
        Guid id, int revisionNumber, [FromBody] ChangePoiNarrationRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new DiscardPoiNarrationCommand(User.GetRequiredUserId(), id, revisionNumber, request), ct), "POI narration draft discarded; it is kept as history."));

    [HttpGet("technical/poi-verifications")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<PoiVerificationQueueItem>>>> VerificationQueue([FromQuery] Guid? mapVersionId, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListPoiVerificationQueueQuery(mapVersionId), ct), "Verification queue retrieved."));

    [HttpPost("technical/poi-proposals/{id:guid}/revisions/{revisionNumber:int}/verification")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public ActionResult<BaseResponse<object?>> RecordVerification(
        Guid id, int revisionNumber, [FromBody] VerifyPoiProposalRequest request) =>
        StatusCode(StatusCodes.Status410Gone, BaseResponse.Fail(
            "Đã bỏ kiểm chứng POI bằng tick tay. Hãy chạy robot tới điểm và xác nhận hình ảnh camera.",
            "MANUAL_POI_VERIFICATION_RETIRED"));
}
