using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands.Flows;

namespace SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;

/// <summary>Records one robot result (ADR-0042 §3). The acknowledgement follows the commit; what the result does is the command's flow's.</summary>
public sealed class ReportCommandResultCommandHandler(IRobotCommandRepository robotCommands, IRouteRevisionRepository revisions, RobotCommandFlows flows)
    : IRequestHandler<ReportCommandResultCommand, CommandResultAck>
{
    public async Task<CommandResultAck> Handle(ReportCommandResultCommand result, CancellationToken ct)
    {
        var known = await robotCommands.FindAsync(result.CommandId, ct);
        if (known is null || await revisions.GetRobotCodeAsync(known.RobotId, ct) != result.RobotCode)
            throw RobotCommandResults.NotFound();
        return await flows.Of(known).ReportAsync(known, result, ct);
    }
}
