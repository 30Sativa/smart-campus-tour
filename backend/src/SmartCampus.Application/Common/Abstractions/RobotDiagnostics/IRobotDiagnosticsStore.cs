using SmartCampus.Application.Features.RobotDiagnostics.Models;

namespace SmartCampus.Application.Common.Abstractions.RobotDiagnostics;

public interface IRobotDiagnosticsStore
{
    Task<bool> ApplyAsync(
        RobotDiagnosticsSnapshot snapshot,
        CancellationToken cancellationToken);

    RobotDiagnosticsSnapshot? GetLatest(string robotCode);

    IReadOnlyList<RobotDiagnosticsSnapshot> GetAll();
}
