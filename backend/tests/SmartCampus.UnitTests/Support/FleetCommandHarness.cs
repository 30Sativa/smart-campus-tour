using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Notifications;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetCommands.Commands.SweepRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Flows;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests.Support;

/// <summary>
/// The poll, result and sweep handlers of Fleet Commands v1 for one robot, over in-memory boundaries. A test replaces the
/// boundaries it is about; the others answer nothing, and the Tour ones refuse any call.
/// </summary>
internal sealed class FleetCommandHarness
{
    private readonly Robot robot;

    public FleetCommandHarness(Robot robot, TimeProvider clock, FleetCommandSettings? settings = null)
    {
        this.robot = robot;
        Clock = clock;
        Settings = settings ?? new FleetCommandSettings();
        Revisions = Stub.Of<IRouteRevisionRepository>((method, args) => method.Name switch
        {
            nameof(IRouteRevisionRepository.FindPhysicalRobotAsync) => Task.FromResult(robot.RobotCode == (string)args[0]! ? robot : null),
            nameof(IRouteRevisionRepository.GetRobotCodeAsync) => Task.FromResult(robot.Id == (Guid)args[0]! ? robot.RobotCode : null),
            _ => Stub.Nothing(method.ReturnType)
        });
        PoiCheckRuns = Stub.Of<IPoiCheckRunRepository>((method, args) => method.Name switch
        {
            nameof(IPoiCheckRunRepository.LockPhysicalRobotAsync) => Task.FromResult(robot.Id == (Guid)args[0]! ? robot : null),
            nameof(IPoiCheckRunRepository.LockByCommandIdAsync) => Task.FromResult(PoiRuns.SingleOrDefault(run => run.RobotCommandId == (Guid)args[0]!)),
            nameof(IPoiCheckRunRepository.AddAuditLog) => Record((AuditLog)args[0]!),
            _ => Stub.Nothing(method.ReturnType)
        });
    }

    public InMemoryRobotCommands Commands { get; init; } = new();
    public ITourManagementRepository Tours { get; init; } = Stub.Refusing<ITourManagementRepository>();
    public IRegistrationRepository Registrations { get; init; } = Stub.Refusing<IRegistrationRepository>();
    public ITourVoteRepository Votes { get; init; } = Stub.Refusing<ITourVoteRepository>();
    public IRouteRevisionRepository Revisions { get; init; }
    public IPoiCheckRunRepository PoiCheckRuns { get; init; }
    public IRouteRobotTestRepository RouteTests { get; init; } = Stub.Empty<IRouteRobotTestRepository>();
    public IMappingSessionRepository MappingSessions { get; init; } = Stub.Empty<IMappingSessionRepository>();
    public MappingSessionLifecycle? Mapping { get; init; }
    public RouteRobotTestProgress? RouteProgress { get; init; }
    public TelemetryStub Telemetry { get; } = new();
    public PollTrackerStub Polls { get; init; } = new();
    public FleetCommandSettings Settings { get; }
    public TimeProvider Clock { get; }

    public List<PoiCheckRun> PoiRuns { get; } = [];
    public List<AuditLog> Audits { get; } = [];
    public RecordingNavNotifier Notices { get; } = new();

    public Task<RobotCommandPollResult> PollAsync(Guid streamId) => PollHandler().Handle(new(robot.RobotCode, streamId), CancellationToken.None);

    public Task<CommandResultAck> ReportAsync(ReportCommandResultCommand result) => ReportHandler().Handle(result, CancellationToken.None);

    public Task<bool> SweepAsync(RobotCommand command) => SweepHandler().Handle(new(command.Id), CancellationToken.None);

    public PollRobotCommandCommandHandler PollHandler() => new(Revisions, Flows(), Polls, Telemetry, Settings, Clock);

    public ReportCommandResultCommandHandler ReportHandler() => new(Commands, Revisions, Flows());

    public SweepRobotCommandCommandHandler SweepHandler() => new(Commands, Flows());

    private RobotCommandFlows Flows()
    {
        var mapping = Mapping ?? new(MappingSessions, Commands, Stub.Empty<IMappingPreviewStore>(), new MappingEventQueue());
        return new(new(mapping, Commands, Settings, Clock), new(Commands, mapping, Settings, Clock),
            new(PoiCheckRuns, Commands, Notices, Settings, Clock),
            Run(new PoiCheckRunProgress(PoiCheckRuns, new(PoiCheckRuns, Notices), Settings)),
            Run(RouteProgress ?? new(RouteTests, Commands, Revisions, Settings, new NoRouteTestRunNotifier(), new NoRouteQueueNotifier(), new NoStaffNoticeNotifier())),
            new(Tours, Commands, Registrations, Revisions, Votes, new(RouteTests, Revisions, Settings), Telemetry, Settings, Clock));
    }

    private RunCommandFlow<TRun> Run<TRun>(TRun run) where TRun : IRobotRunProgress =>
        new(run, Commands, PoiCheckRuns, Revisions, Telemetry, Polls, Settings, Clock);

    private object? Record(AuditLog audit)
    {
        Audits.Add(audit);
        return null;
    }
}
