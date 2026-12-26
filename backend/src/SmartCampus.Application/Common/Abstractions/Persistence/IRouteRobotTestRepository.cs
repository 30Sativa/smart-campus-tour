using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// ADR-0098: route test runs by the real robot, their ROUTE_TEST commands and the cumulative leg evidence. Runs inside the
/// caller's transaction and never commits on its own except <see cref="FlushAsync"/>, which writes inside it.
/// </summary>
public interface IRouteRobotTestRepository
{
    Task<bool> HasOpenRunForRobotAsync(Guid robotId, CancellationToken ct);

    /// <summary>The run with its legs, robot and starter; untracked.</summary>
    Task<RouteRobotTestRun?> FindRunAsync(Guid runId, CancellationToken ct);

    /// <summary>UPDLOCK on the run row; the run and its legs are tracked.</summary>
    Task<RouteRobotTestRun?> LockRunAsync(Guid runId, CancellationToken ct);

    /// <summary>UPDLOCK on the run whose leg holds <paramref name="commandId"/>; the run and its legs are tracked.</summary>
    Task<RouteRobotTestRun?> LockRunByCommandIdAsync(Guid commandId, CancellationToken ct);

    /// <summary>Every run of the revision, newest first, with legs, robot and starter; untracked.</summary>
    Task<IReadOnlyList<RouteRobotTestRun>> ListRunsForRevisionAsync(Guid routeRevisionId, CancellationToken ct);

    Task<RobotCommand?> FindOpenGoToAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenGoToAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> FindOpenCancelForRobotAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenCancelForRobotAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenCancelAsync(Guid goToCommandId, CancellationToken ct);

    /// <summary>
    /// The stop of the newest TOUR GoTo of <paramref name="tourId"/> that arrived, other than <paramref name="exceptCommandId"/>;
    /// null when the Tour has not arrived anywhere yet.
    /// </summary>
    Task<Guid?> FindLastArrivedTourStopAsync(Guid tourId, Guid exceptCommandId, CancellationToken ct);

    /// <summary>How often each leg between <paramref name="nodes"/> was driven on the map version, and how often within the threshold.</summary>
    Task<IReadOnlyList<RobotLegEvidenceCount>> CountLegEvidenceAsync(Guid mapVersionId, IReadOnlyCollection<string> nodes, CancellationToken ct);

    void Add(RobotCommand command);
    void Add(RouteRobotTestRun run);
    void Add(RobotLegEvidence evidence);
    void AddAuditLog(AuditLog auditLog);
    Task FlushAsync(CancellationToken ct);
}
