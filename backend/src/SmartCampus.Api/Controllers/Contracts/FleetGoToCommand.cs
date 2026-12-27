namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetGoToCommand(Guid CommandId, string Kind, Guid? LegId, string MapKey, string FrameId, double X, double Y, double Yaw,
    Guid? StopId, DateTimeOffset IssuedAt, DateTimeOffset AcceptBy);
