using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.FleetCommands.Queries.ListDueRobotCommands;

/// <summary>Open commands that look due, unlocked. Each is decided again under its locks, so a stale answer does nothing.</summary>
public sealed record ListDueRobotCommandsQuery : IQuery<IReadOnlyList<Guid>>;
