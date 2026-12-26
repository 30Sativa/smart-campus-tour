namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetCommandResultRequest(Guid CommandId, Guid? LegId, Guid StreamId, DateTimeOffset ReportedAt, string Phase, string? Outcome, string? Reason,
    FleetMapLoadResultPayload? Payload = null, FleetArrivedPoseRequest? ArrivedPose = null);
