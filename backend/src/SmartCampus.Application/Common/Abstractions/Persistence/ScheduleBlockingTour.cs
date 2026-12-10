using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>A Tour not cancelled with the robot holds it still has; <see cref="Occupies"/> says whether it stops a window being closed.</summary>
public sealed record ScheduleBlockingTour(Guid Id, string Name, DateTimeOffset ScheduledStartAt, string State, bool IsShortNotice,
    IReadOnlyList<ScheduleHold> Holds)
{
    /// <summary>Starts in the window, or holds a robot in it: the same test <see cref="IScheduleBlockRepository.ListToursInWindowAsync"/> applies in SQL.</summary>
    public bool Occupies(DateTimeOffset startsAt, DateTimeOffset endsAt) =>
        (ScheduledStartAt >= startsAt && ScheduledStartAt < endsAt) || Holds.Any(hold => hold.StartsAt < endsAt && hold.EndsAt > startsAt);
}
