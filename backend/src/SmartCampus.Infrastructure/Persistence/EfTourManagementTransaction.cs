using System.Data;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence;

public sealed class EfTourManagementTransaction(ApplicationDbContext db) : ITourManagementTransaction
{
    private static readonly int[] ConflictErrors = [1205, 1222, 3960, 2601, 2627, 51021];

    public Task<T> ExecuteAsync<T>(Func<Task<T>> operation, CancellationToken ct) =>
        EfTransactionExecutor.ExecuteAsync(
            db,
            IsolationLevel.ReadCommitted,
            ConflictErrors,
            "Dữ liệu Tour hoặc danh mục liên quan đang thay đổi. Tải lại và thử lại.",
            "TOUR_CONCURRENT_CHANGE",
            operation,
            ct);
}
