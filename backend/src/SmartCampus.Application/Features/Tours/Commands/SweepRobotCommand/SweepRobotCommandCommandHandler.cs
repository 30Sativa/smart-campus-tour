using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SweepRobotCommand;

public sealed class SweepRobotCommandCommandHandler(ITourManagementRepository repository, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, IFleetTelemetryStore telemetry, FleetCommandSettings settings, TimeProvider clock,
    MappingSessionLifecycle? mapping = null)
    : IRequestHandler<SweepRobotCommandCommand, bool>
{
    public async Task<bool> Handle(SweepRobotCommandCommand sweep, CancellationToken ct)
    {
        if (await repository.FindCommandAsync(sweep.CommandId, ct) is not { } known) return false;
        if (RobotCommandKinds.IsMapping(known.Kind))
        {
            if (mapping is null) return false;
            await mapping.LockRobotAsync(known.RobotId, ct);
            if (await repository.LockCommandAsync(sweep.CommandId, ct) is not { } mappingCommand) return false;
            var nowMapping = clock.GetUtcNow();
            if (RobotCommandTimeouts.Decide(mappingCommand, null, nowMapping, settings) is null) return false;
            await mapping.OnTimeoutAsync(mappingCommand, nowMapping, ct);
            return true;
        }
        if (known.Kind == RobotCommandKinds.LoadMap)
        {
            if (await repository.LockCommandAsync(sweep.CommandId, ct) is not { } loadMap) return false;
            var nowLoad = clock.GetUtcNow();
            if (RobotCommandTimeouts.Decide(loadMap, null, nowLoad, settings) is not { } loadTimeout) return false;
            if (loadTimeout.State == RobotCommandStates.Expired)
                loadMap.Expire(nowLoad, loadTimeout.Reason);
            else
                loadMap.Finish(RobotCommandStates.Failed, nowLoad, loadTimeout.Reason);
            await repository.RecordMapLoadFailureAsync(loadMap.RobotId, loadTimeout.Reason, nowLoad, ct);
            return true;
        }
        if (known.TourId is not { } tourId || await registrations.LockTourAsync(tourId, ct) is not { } tour) return false;
        if (await repository.LockCommandAsync(sweep.CommandId, ct) is not { } command) return false;

        var now = clock.GetUtcNow();
        var snapshot = RobotTelemetry.Latest(telemetry, await revisions.GetRobotCodeAsync(command.RobotId, ct));
        if (RobotCommandTimeouts.Decide(command, snapshot?.Report.StreamId, now, settings) is not { } timeout) return false;
        var fresh = snapshot is not null && now - snapshot.ReceivedAt <= settings.MaxTelemetryAge;
        RobotCommandTimeouts.Apply(repository, tour, command, timeout, fresh, now);
        return true;
    }
}
