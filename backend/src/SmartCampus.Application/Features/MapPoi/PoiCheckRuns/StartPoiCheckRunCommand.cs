using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record StartPoiCheckRunCommand(Guid PoiRevisionId, Guid ActorUserId) : ITourMutationCommand<PoiCheckRunView>;

public sealed class StartPoiCheckRunCommandValidator : AbstractValidator<StartPoiCheckRunCommand>
{
    public StartPoiCheckRunCommandValidator()
    {
        RuleFor(c => c.PoiRevisionId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}

public sealed class StartPoiCheckRunCommandHandler(
    IPoiCheckRunRepository poiCheckRuns,
    FleetCommandSettings settings,
    TimeProvider clock,
    ITechnicalNavAndPoiCheckNotifier? notifier = null,
    ITourManagementRepository? tours = null,
    IRouteRobotTestRepository? routeTests = null,
    IFleetTelemetryStore? telemetry = null)
    : IRequestHandler<StartPoiCheckRunCommand, PoiCheckRunView>
{
    public async Task<PoiCheckRunView> Handle(StartPoiCheckRunCommand command, CancellationToken ct)
    {
        var revision = await poiCheckRuns.FindPoiRevisionWithDetailsAsync(command.PoiRevisionId, ct)
            ?? throw new NotFoundException("POI proposal revision", command.PoiRevisionId);

        if (revision.PoiProposalSubmission is null ||
            revision.Proposal.DiscardedAt is not null ||
            revision.Proposal.RetiredAt is not null ||
            revision.Proposal.CurrentRevision != revision.RevisionNumber ||
            revision.PoiVerificationRecord is not null)
        {
            throw new ConflictException("Phiên bản POI này không còn ở trạng thái chờ kiểm chứng.", "POI_NOT_PENDING");
        }

        var mapAreaName = revision.MapVersion.AreaKeyNavigation.DisplayName;
        var mapVersionNumber = revision.MapVersion.VersionNumber;

        // The robot conditions and their 409 codes are shared with the route test run (ADR-0098).
        var chosen = (await RobotRunEligibility.ChooseAsync(new RobotRunSources(poiCheckRuns, tours, routeTests, telemetry),
            robot => robot.AssignedMapVersionId == revision.MapVersionId && robot.RobotMapLoad?.LoadedMapVersionId == revision.MapVersionId,
            mapAreaName, mapVersionNumber, clock.GetUtcNow(), settings.AcceptWindow + settings.LegResultTimeout, lockChosen: true, ct)).Require();

        var now = clock.GetUtcNow();
        var goTo = RobotCommand.PoiCheckGoTo(
            chosen.Id,
            revision.MapVersion.MapKey,
            revision.MapVersion.FrameId,
            revision.X,
            revision.Y,
            revision.Yaw,
            now,
            now + settings.AcceptWindow,
            command.ActorUserId);
        poiCheckRuns.Add(goTo);

        var run = new PoiCheckRun
        {
            Id = Guid.NewGuid(),
            PoiRevisionId = revision.Id,
            ProposalId = revision.ProposalId,
            MapVersionId = revision.MapVersionId,
            PhysicalRobotId = chosen.Id,
            RobotCommandId = goTo.Id,
            StartedByUserId = command.ActorUserId,
            StartedAt = now,
            Status = PoiCheckRunStatuses.Queued
        };
        poiCheckRuns.Add(run);
        notifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);

        return PoiCheckRunMapper.ToView(run, chosen);
    }
}
