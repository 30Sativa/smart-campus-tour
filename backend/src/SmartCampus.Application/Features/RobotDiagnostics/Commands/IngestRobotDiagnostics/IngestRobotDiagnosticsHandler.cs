using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using SmartCampus.Application.Features.RobotDiagnostics.Models;

namespace SmartCampus.Application.Features.RobotDiagnostics.Commands.IngestRobotDiagnostics;

public sealed class IngestRobotDiagnosticsHandler(
    IRobotDiagnosticsStore store,
    TimeProvider clock,
    IFleetRobotHostTracker? hostTracker = null,
    ILogger<IngestRobotDiagnosticsHandler>? logger = null) : IRequestHandler<IngestRobotDiagnostics, IngestRobotDiagnosticsResult>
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
        if (accepted && hostTracker is not null &&
            NormalizedRobotHostIdentity.Normalize(request.Report.HostId, request.Report.Hostname).HasAny)
        {
            try
            {
                await hostTracker.RecordHostSeenAsync(
                    request.Robot.RobotCode,
                    request.Report.HostId,
                    request.Report.Hostname,
                    now,
                    IFleetRobotHostTracker.SourceDiagnostics,
                    cancellationToken);
            }
            catch (Exception exception)
            {
                logger?.LogError(exception,
                    "Robot diagnostics report could not persist host identity for robot {RobotCode}; diagnostics remain accepted.",
                    request.Robot.RobotCode);
            }
        }
        return new IngestRobotDiagnosticsResult(accepted, now);
    }
}
