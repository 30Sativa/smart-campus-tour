using Microsoft.EntityFrameworkCore;

namespace SmartCampus.Infrastructure.Persistence.Internal;

/// <summary>
/// Acquires a transaction-scoped SQL Server exclusive application lock (<c>sys.sp_getapplock</c>)
/// with a 10-second timeout, throwing the caller-specified SQL error number if the lock cannot be obtained.
/// </summary>
internal static class SqlAppLock
{
    public static Task AcquireAsync(
        ApplicationDbContext dbContext,
        string resource,
        int errorNumber,
        string errorMessage,
        CancellationToken cancellationToken) =>
        dbContext.Database.ExecuteSqlInterpolatedAsync($"""
            DECLARE @lockResult int;
            EXEC @lockResult = sys.sp_getapplock @Resource = {resource}, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
            IF @lockResult < 0 THROW {errorNumber}, {errorMessage}, 1;
            """, cancellationToken);
}
