using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.ReportCommandResult;

public static class CommandResultPhases
{
    public const string Accepted = "ACCEPTED";
    public const string Rejected = "REJECTED";
    public const string Terminal = "TERMINAL";
}
