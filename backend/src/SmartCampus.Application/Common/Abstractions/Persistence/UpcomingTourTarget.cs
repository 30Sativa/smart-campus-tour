using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>What the shared robot rule needs to judge an upcoming Tour: its robot, revision and the revision's map with its area.</summary>
public sealed record UpcomingTourTarget(Guid TourId, string TourName, DateTimeOffset ScheduledStartAt, Guid RobotId,
    RouteRevision Revision, MapVersion Map);
