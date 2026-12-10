using FluentValidation;
using MediatR;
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
    ITechnicalNavAndPoiCheckNotifier? notifier = null)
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

        var candidates = (await poiCheckRuns.ListPhysicalRobotsWithNavStateAsync(ct))
            .Where(r => !r.IsDeactivated &&
                        r.AssignedMapVersionId == revision.MapVersionId &&
                        r.RobotMapLoad?.LoadedMapVersionId == revision.MapVersionId)
            .ToArray();

        if (candidates.Length == 0)
            throw new ConflictException($"Không có robot nào đã nạp bản đồ {mapAreaName} v{mapVersionNumber}.", "NO_READY_ROBOT");

        var navOnCandidates = candidates.Where(r => r.NavActive).ToArray();
        if (navOnCandidates.Length == 0)
            throw new ConflictException($"Robot trên bản đồ {mapAreaName} v{mapVersionNumber} chưa bật Nav2.", "NAV_OFF");

        Robot? chosen = null;
        foreach (var candidate in navOnCandidates)
        {
            var locked = await poiCheckRuns.LockPhysicalRobotAsync(candidate.Id, ct);
            if (locked is null || locked.IsDeactivated ||
                locked.AssignedMapVersionId != revision.MapVersionId ||
                locked.RobotMapLoad?.LoadedMapVersionId != revision.MapVersionId ||
                !locked.NavActive)
            {
                continue;
            }

            if (locked.CurrentTourId is not null ||
                await poiCheckRuns.HasActiveMappingSessionAsync(locked.Id, ct) ||
                await poiCheckRuns.HasOpenPrimaryCommandAsync(locked.Id, ct) ||
                await poiCheckRuns.HasOpenPoiCheckRunAsync(locked.Id, ct))
            {
                continue;
            }

            chosen = locked;
            break;
        }

        if (chosen is null)
            throw new ConflictException($"Robot trên bản đồ {mapAreaName} v{mapVersionNumber} đang bận thực hiện lệnh khác.", "ROBOT_BUSY");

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
