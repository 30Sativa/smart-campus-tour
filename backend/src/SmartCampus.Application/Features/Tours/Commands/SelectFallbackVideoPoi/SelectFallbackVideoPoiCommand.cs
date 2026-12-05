using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SelectFallbackVideoPoi;

public sealed record SelectFallbackVideoPoiRequest(Guid RevisionStopId);

/// <summary>
/// ADR-0075 stage 2 (update 2026-12-04): while Viewers watch the fallback video, the Operator chooses the POI the
/// recording plays from; the relay jumps to that POI's mark. The robot's progress never moves the recording.
/// </summary>
public sealed record SelectFallbackVideoPoiCommand(Guid Id, Guid Actor, Guid RevisionStopId) : ITourMutationCommand<TourMutationResult>;

public sealed class SelectFallbackVideoPoiCommandValidator : AbstractValidator<SelectFallbackVideoPoiCommand>
{
    public SelectFallbackVideoPoiCommandValidator()
    {
        RuleFor(c => c.Id).NotEmpty();
        RuleFor(c => c.Actor).NotEmpty();
        RuleFor(c => c.RevisionStopId).NotEmpty();
    }
}

/// <summary>
/// Only the Tour's Operator, only while RUNNING and switched to the fallback video, and only a POI with a mark in the
/// current video. Writes <c>FALLBACK_VIDEO_POI_SELECTED</c> with the actor and the stop; choosing again, even the same
/// POI, plays it from its mark again.
/// </summary>
public sealed class SelectFallbackVideoPoiCommandHandler(ITourManagementRepository repository, IRegistrationRepository registrations,
    TimeProvider clock) : IRequestHandler<SelectFallbackVideoPoiCommand, TourMutationResult>
{
    public async Task<TourMutationResult> Handle(SelectFallbackVideoPoiCommand command, CancellationToken ct)
    {
        var tour = await registrations.LockTourAsync(command.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        if (tour.OperatorUserId != command.Actor)
            throw new ForbiddenException("Chỉ người vận hành được giao cho Tour mới chọn được điểm trong video dự phòng.");
        if (tour.State != TourRuntime.Running) throw Invalid("Chỉ chọn điểm khi Tour đang chạy.");
        if ((await repository.GetVideoModeAsync(tour.Id, ct)).Mode != TourVideoModes.Fallback)
            throw Invalid("Viewer đang xem hình trực tiếp; hãy chuyển sang video dự phòng trước.");
        var marks = TourFallbackVideoMarks.For(await repository.GetFallbackVideoMarksAsync(tour.Id, ct), tour.FallbackVideoUrl);
        if (marks.All(m => m.RevisionStopId != command.RevisionStopId))
            throw Invalid("Điểm này chưa có mốc thời gian trong video dự phòng.");

        repository.AddEvent(new TourEvent
        {
            TourId = tour.Id, EventType = TourLifecycleEvents.FallbackVideoPoiSelected, OccurredAt = clock.GetUtcNow(),
            RobotId = tour.AssignedRobotId, RouteId = tour.ActiveRouteId, ActorUserId = command.Actor,
            DataJson = TourFallbackVideoPoi.Data(command.RevisionStopId)
        });
        return new(tour.Id);
    }

    private static ConflictException Invalid(string message) => new(message, TourVideoModes.InvalidCode);
}
