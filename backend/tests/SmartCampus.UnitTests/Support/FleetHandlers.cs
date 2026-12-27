using Microsoft.Extensions.Logging.Abstractions;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;

namespace SmartCampus.UnitTests.Support;

/// <summary>
/// The fleet handlers with many boundaries, for tests that care about a few of them. What a test leaves out answers
/// with nothing; production always supplies every one.
/// </summary>
internal static class FleetHandlers
{
    public static readonly FleetSyncSettings Settings = new(TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5),
        TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(5));

    public static SyncFleetTelemetryHandler Sync(IFleetTelemetryStore store, IFleetRobotConnectionConfirmationStore confirmations,
        TimeProvider clock, IFleetRobotHostTracker? hosts = null, IFleetRobotNavStateStore? navStates = null,
        ITechnicalNavAndPoiCheckNotifier? navNotifier = null, IRobotBridgeVersionRecorder? bridgeVersions = null) =>
        new(store, confirmations, clock, NullLogger<SyncFleetTelemetryHandler>.Instance,
            hosts ?? Stub.Empty<IFleetRobotHostTracker>(), navStates ?? Stub.Empty<IFleetRobotNavStateStore>(),
            navNotifier ?? Stub.Empty<ITechnicalNavAndPoiCheckNotifier>(), bridgeVersions ?? Stub.Empty<IRobotBridgeVersionRecorder>(),
            Stub.Empty<IFleetRobotSavedPoseStore>(), Settings);

    public static ListPhysicalRobotsQueryHandler RobotList(IPhysicalRobotRepository robots, IFleetTelemetryStore telemetry, TimeProvider clock,
        FleetSyncSettings? settings = null, InMemoryRobotCommands? commands = null, IMappingSessionRepository? sessions = null,
        IRobotCommandPollTracker? polls = null, MappingSettings? mapping = null) =>
        new(robots, commands ?? new InMemoryRobotCommands(), telemetry, settings ?? Settings, clock,
            sessions ?? Stub.Empty<IMappingSessionRepository>(), polls ?? new PollTrackerStub(), mapping ?? new MappingSettings(),
            Stub.Empty<IPoiCheckRunRepository>(), new BridgeVersionSettings(), Stub.Empty<IMapVersionRepository>());
}
