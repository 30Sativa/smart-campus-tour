using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SweepRobotCommand;

public sealed class ListDueRobotCommandsQueryHandler(ITourManagementRepository repository, IRouteRevisionRepository revisions,
    IFleetTelemetryStore telemetry, FleetCommandSettings settings, TimeProvider clock, IRobotCommandPollTracker? polls = null)
    : IRequestHandler<ListDueRobotCommandsQuery, IReadOnlyList<Guid>>
{
    public async Task<IReadOnlyList<Guid>> Handle(ListDueRobotCommandsQuery query, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var due = new List<Guid>();
        foreach (var command in await repository.ListOpenCommandsAsync(ct))
        {
            var snapshot = RobotTelemetry.Latest(telemetry, await revisions.GetRobotCodeAsync(command.RobotId, ct));
            if (RobotCommandTimeouts.Decide(command, snapshot?.Report.StreamId, now, settings) is not null ||
                RouteRobotTestProgress.Disconnected(command, polls?.LastPollAt(command.RobotId), now) is not null)
                due.Add(command.Id);
        }
        return due;
    }
}
