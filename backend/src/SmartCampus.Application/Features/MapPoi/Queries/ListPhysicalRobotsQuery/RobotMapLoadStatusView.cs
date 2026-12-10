using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RobotMapLoadStatusView(
    string State,
    Guid? LoadedMapVersionId,
    string? LoadedPackageSha256,
    DateTimeOffset? MapLoadedAt,
    Guid? OpenCommandId,
    string? OpenCommandState,
    string? LastErrorCode,
    DateTimeOffset? LastErrorAt,
    bool MatchesAssignedMap,
    bool ReportingAfterLoad,
    // When the open LoadMap reached the robot; null while it waits PENDING for the robot's next poll.
    DateTimeOffset? OpenCommandDeliveredAt = null);
