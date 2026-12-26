namespace SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;

public sealed record CommandResultAck(bool Accepted, bool Duplicate, string CommandState);
