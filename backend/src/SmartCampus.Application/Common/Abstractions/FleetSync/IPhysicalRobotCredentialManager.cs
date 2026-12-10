using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public interface IPhysicalRobotCredentialManager
{
    Task<RobotCredentialChangeResult> ChangeAsync(
        string robotCode, RobotCredentialOperation operation, Guid requestId, Guid? actorUserId,
        string source, string? expectedRowVersion, string? reason, CancellationToken cancellationToken);

    Task<RobotCredentialView?> GetAsync(string robotCode, CancellationToken cancellationToken);

    Task<PagedResult<RobotCredentialAuditEntry>> ListAuditAsync(
        RobotCredentialAuditFilter filter, CancellationToken cancellationToken);
}
