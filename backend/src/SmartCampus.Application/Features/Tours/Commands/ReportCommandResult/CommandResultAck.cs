using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.ReportCommandResult;

public sealed record CommandResultAck(bool Accepted, bool Duplicate, string CommandState);
