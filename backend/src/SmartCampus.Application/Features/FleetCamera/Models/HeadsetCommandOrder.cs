namespace SmartCampus.Application.Features.FleetCamera;

/// <summary>What the robot receives with its camera poll: run <see cref="Action"/> on the headset once.</summary>
public sealed record HeadsetCommandOrder(Guid Id, string Action);
