using System.Data;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence;

public sealed class EfAccountTransaction(ApplicationDbContext db) : IAccountTransaction
{
    private static readonly int[] ConflictErrors = [1205, 1222];

    public Task<T> ExecuteAsync<T>(Func<Task<T>> operation, CancellationToken ct) =>
        EfTransactionExecutor.ExecuteAsync(
            db,
            IsolationLevel.ReadCommitted,
            ConflictErrors,
            "Account data changed concurrently. Retry the request.",
            "ACCOUNT_CONCURRENT_CHANGE",
            operation,
            ct);
}
