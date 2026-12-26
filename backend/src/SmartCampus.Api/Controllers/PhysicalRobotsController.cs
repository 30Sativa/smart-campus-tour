using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.ActivatePhysicalRobot;
using SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;
using SmartCampus.Application.Features.MapPoi.Commands.DeactivatePhysicalRobot;
using SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;
using SmartCampus.Application.Features.MapPoi.Commands.ReloadPhysicalRobotMap;
using SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;
using SmartCampus.Application.Features.MapPoi.Commands.SetRobotInitialPose;
using SmartCampus.Application.Features.MapPoi.Commands.SetRobotNav;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;
using SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;
using SmartCampus.Application.Features.RobotCredentials.Commands.ChangeRobotCredential;
using SmartCampus.Application.Features.Tours.Commands.ReleaseRobotInspection;
using SmartCampus.Application.Features.Tours.Commands.SetRobotDispatch;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api/technical/physical-robots")]
public sealed class PhysicalRobotsController(ISender sender) : ControllerBase
{
    [HttpGet]
    [Authorize(Roles = ApiRolePolicies.RobotListRoles)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<PhysicalRobotStatus>>>> ListPhysicalRobots(
        [FromQuery] bool includeDeactivated = false, CancellationToken ct = default) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListPhysicalRobotsQuery(includeDeactivated), ct), "Physical robots retrieved."));

    [HttpPost]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<PhysicalRobotOption>>> RegisterPhysicalRobot(
        [FromBody] RegisterPhysicalRobotRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new RegisterPhysicalRobotCommand(User.GetRequiredUserId(), request), ct), "Physical robot identity registered."));

    [HttpGet("{id:guid}/affected-tours")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<RobotAffectedTour>>>> ListRobotAffectedTours(
        Guid id, [FromQuery] Guid? mapVersionId, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListRobotAffectedToursQuery(id, mapVersionId), ct), "Affected Tours retrieved."));

    [HttpPost("{id:guid}/deactivate")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<RobotLifecycleResult>>> DeactivateRobot(
        Guid id, [FromBody] DeactivatePhysicalRobotRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new DeactivatePhysicalRobotCommand(id, User.GetRequiredUserId(), request), ct), "Robot deactivated."));

    [HttpPost("{id:guid}/activate")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<RobotLifecycleResult>>> ActivateRobot(
        Guid id, [FromBody] ActivatePhysicalRobotRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ActivatePhysicalRobotCommand(id, User.GetRequiredUserId(), request), ct), "Robot activated."));

    [HttpPut("{id:guid}/display-name")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<RobotRenameResult>>> RenamePhysicalRobot(
        Guid id, [FromBody] RenamePhysicalRobotRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new RenamePhysicalRobotCommand(id, User.GetRequiredUserId(), request), ct), "Robot renamed."));

    [HttpPost("{id:guid}/release-inspection")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<ReleaseRobotInspectionResult>>> ReleaseRobotInspection(
        Guid id, [FromBody] ReleaseRobotInspectionRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ReleaseRobotInspectionCommand(id, User.GetRequiredUserId(), request), ct), "Robot released."));

    [HttpPost("{id:guid}/dispatch")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<SetRobotDispatchResult>>> SetRobotDispatch(
        Guid id, [FromBody] SetRobotDispatchRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new SetRobotDispatchCommand(id, User.GetRequiredUserId(), request), ct), "Robot dispatch changed."));

    [HttpPut("{id:guid}/map-assignment")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<RobotMapAssignmentView>>> AssignRobotMap(
        Guid id, [FromBody] AssignPhysicalRobotMapRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ChangePhysicalRobotMapAssignmentCommand(id, User.GetRequiredUserId(),
            request.RequestId, request.ExpectedConfigVersion, request.MapVersionId), ct), "Robot map assigned."));

    [HttpDelete("{id:guid}/map-assignment")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<RobotMapAssignmentView>>> ClearRobotMap(
        Guid id, [FromBody] ClearPhysicalRobotMapRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ChangePhysicalRobotMapAssignmentCommand(id, User.GetRequiredUserId(),
            request.RequestId, request.ExpectedConfigVersion, null), ct), "Robot map assignment cleared."));

    [HttpPost("{id:guid}/reload-map")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<RobotMapReloadResult>>> ReloadRobotMap(
        Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ReloadPhysicalRobotMapCommand(id, User.GetRequiredUserId()), ct), "Robot map reload queued."));

    [HttpPut("{id:guid}/nav")]
    [HttpPost("{id:guid}/nav")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<RobotNavCommandView>>> SetRobotNav(
        Guid id, [FromBody] SetRobotNavRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new SetRobotNavCommand(id, User.GetRequiredUserId(), request.Active), ct),
            request.Active ? "StartNav command queued." : "StopNav command queued."));

    [HttpPost("{id:guid}/initial-pose")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<SetRobotInitialPoseResult>>> SetRobotInitialPose(
        Guid id, [FromBody] SetRobotInitialPoseRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(
            new SetRobotInitialPoseCommand(id, request.X, request.Y, request.YawDeg, User.GetRequiredUserId(), request.Source), ct),
            "SetInitialPose command queued."));

    [HttpPost("{id:guid}/credential")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public Task<ActionResult<BaseResponse<RobotCredentialChangeResult>>> IssuePhysicalRobotCredential(
        Guid id, [FromBody] ChangeRobotCredentialRequest request, CancellationToken ct) =>
        ChangePhysicalRobotCredentialAsync(id, request, rotate: false, ct);

    [HttpPost("{id:guid}/credential/rotate")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public Task<ActionResult<BaseResponse<RobotCredentialChangeResult>>> RotatePhysicalRobotCredential(
        Guid id, [FromBody] ChangeRobotCredentialRequest request, CancellationToken ct) =>
        ChangePhysicalRobotCredentialAsync(id, request, rotate: true, ct);

    private async Task<ActionResult<BaseResponse<RobotCredentialChangeResult>>> ChangePhysicalRobotCredentialAsync(
        Guid id, ChangeRobotCredentialRequest request, bool rotate, CancellationToken ct)
    {
        Response.Headers.CacheControl = "no-store";
        Response.Headers.Pragma = "no-cache";
        var robot = (await sender.Send(new ListPhysicalRobotsQuery(IncludeDeactivated: true), ct)).SingleOrDefault(item => item.Id == id)
            ?? throw new NotFoundException("Physical robot", id);
        var result = await sender.Send(new ChangeRobotCredentialCommand(robot.RobotCode,
            User.GetRequiredUserId(), request.RequestId, request.ExpectedConfigVersion, request.Reason,
            rotate ? RobotCredentialOperation.Rotate : RobotCredentialOperation.Issue), ct);
        var message = rotate
            ? "Robot credential rotated. Store this credential now; it cannot be retrieved again."
            : "Robot credential issued. Store this credential now; it cannot be retrieved again.";
        return Ok(BaseResponse.Ok(result, message));
    }
}
