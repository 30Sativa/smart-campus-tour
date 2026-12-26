namespace SmartCampus.Application.Features.FleetCamera.Models;

/// <summary>One Staff press waiting for the robot's next camera poll; never delivered after <see cref="ExpiresAt"/>.</summary>
public sealed record HeadsetCommand(Guid Id, string Action, DateTimeOffset IssuedAt, DateTimeOffset ExpiresAt);
