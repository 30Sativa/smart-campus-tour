using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>What the start gate needs to know about one robot, read the same way by the start and by the robot list.</summary>
/// <param name="LastPollAt">The robot's newest Fleet Commands poll with its current key (in memory), or null.</param>
/// <param name="ActiveSession">Its RUNNING/SAVING scan, if any.</param>
/// <param name="ReservedForTourName">The Tour an effective reservation holds the robot for, if any.</param>
/// <param name="HasBlockingOpenCommand">An open primary command other than an undelivered LoadMap (which a start withdraws).</param>
public sealed record MappingStartFacts(
    Robot Robot, DateTimeOffset? LastPollAt, MappingSession? ActiveSession, string? ReservedForTourName, bool HasBlockingOpenCommand,
    string? TargetAreaKey = null, string? AssignedAreaKey = null, bool AssignedVersionChecked = false);
