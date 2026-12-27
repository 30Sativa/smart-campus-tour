namespace SmartCampus.Application.Features.FleetHead.Models;

public sealed record HeadRobotStatus(
    bool Connected,
    DateTimeOffset? LastPollAt,
    HeadStateReport? Head,
    DateTimeOffset? HeadReceivedAt);
