using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>One conditional UPDATE, outside the request's unit of work like the host identity: no row changes when the
/// robot reports the commit and build already stored (ADR-0096).</summary>
public sealed class EfRobotBridgeVersionRecorder(ApplicationDbContext db) : IRobotBridgeVersionRecorder
{
    public Task RecordAsync(string robotCode, string commit, int? build, DateTimeOffset seenAt, CancellationToken cancellationToken) =>
        db.Robots
            .Where(r => r.RobotCode == robotCode && (r.BridgeCommit == null || r.BridgeCommit != commit || r.BridgeBuild != build))
            .ExecuteUpdateAsync(set => set
                .SetProperty(r => r.BridgeCommit, commit)
                .SetProperty(r => r.BridgeBuild, build)
                .SetProperty(r => r.BridgeSeenAt, seenAt), cancellationToken);
}
