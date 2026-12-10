using System.Data;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence;

public sealed class EfRouteManagementTransaction(ApplicationDbContext db) : IRouteManagementTransaction
{
    private static readonly int[] ConflictErrors = [1205, 1222, 3960, 547];

    public Task<T> ExecuteAsync<T>(Func<Task<T>> operation, CancellationToken ct = default) =>
        EfTransactionExecutor.ExecuteAsync(
            db,
            IsolationLevel.Serializable,
            ConflictErrors,
            "Related Route data changed concurrently. Reload and retry.",
            "ROUTE_CONCURRENT_CHANGE",
            operation,
            ct);
}
