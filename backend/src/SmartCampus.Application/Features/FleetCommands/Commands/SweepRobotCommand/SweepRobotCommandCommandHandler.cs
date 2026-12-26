using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands.Flows;

namespace SmartCampus.Application.Features.FleetCommands.Commands.SweepRobotCommand;

public sealed class SweepRobotCommandCommandHandler(IRobotCommandRepository robotCommands, RobotCommandFlows flows)
    : IRequestHandler<SweepRobotCommandCommand, bool>
{
    public async Task<bool> Handle(SweepRobotCommandCommand sweep, CancellationToken ct) =>
        await robotCommands.FindAsync(sweep.CommandId, ct) is { } known && await flows.Of(known).SweepAsync(known, ct);
}
