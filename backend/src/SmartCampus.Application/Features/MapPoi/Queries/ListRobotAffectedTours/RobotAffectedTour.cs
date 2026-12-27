namespace SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;

public sealed record RobotAffectedTour(Guid TourId, string Name, DateTimeOffset ScheduledStartAt, string State);
