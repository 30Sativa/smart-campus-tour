using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.RobotDiagnostics.Commands.IngestRobotDiagnostics;

public sealed class IngestRobotDiagnosticsHandler(
    IRobotDiagnosticsStore store,
    TimeProvider clock) : IRequestHandler<IngestRobotDiagnostics, IngestRobotDiagnosticsResult>
{
    public async Task<IngestRobotDiagnosticsResult> Handle(
        IngestRobotDiagnostics request,
        CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var snapshot = new RobotDiagnosticsSnapshot(
            request.Robot.RobotCode,
            request.Report.ReportedAt,
            now,
            request.Report.MiniPc,
            request.Report.Ros2,
            request.Report.Sensors);

        var accepted = await store.ApplyAsync(snapshot, cancellationToken);
        return new IngestRobotDiagnosticsResult(accepted, now);
    }
}
