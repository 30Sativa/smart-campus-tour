using System.Data;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Infrastructure.Persistence.Internal;

/// <summary>
/// Executes a transactional Unit-of-Work delegate under a specified isolation level
/// and translates transient SQL concurrency errors into domain-level <see cref="ConflictException"/>.
/// </summary>
internal static class EfTransactionExecutor
{
    public static async Task<T> ExecuteAsync<T>(
        ApplicationDbContext db,
        IsolationLevel isolationLevel,
        int[] conflictSqlErrors,
        string conflictMessage,
        string conflictCode,
        Func<Task<T>> operation,
        CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(isolationLevel, cancellationToken);
        try
        {
            var result = await operation();
            await transaction.CommitAsync(cancellationToken);
            return result;
        }
        catch (Exception error) when (EfSqlExceptionTranslator.HasErrorNumber(error, conflictSqlErrors))
        {
            throw new ConflictException(conflictMessage, conflictCode);
        }
    }
}
