namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>Wire shape of <c>data.command</c> when <c>kind == "SetInitialPose"</c> (docs/contracts/fleet-commands/v1).</summary>
public sealed record FleetSetInitialPoseCommand(
    Guid CommandId,
    string Kind,
    string MapKey,
    string FrameId,
    double X,
    double Y,
    double Yaw,
    DateTimeOffset IssuedAt);
