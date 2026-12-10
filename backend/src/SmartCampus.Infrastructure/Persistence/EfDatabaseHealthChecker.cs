using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Infrastructure.Persistence;

public sealed class EfDatabaseHealthChecker(ApplicationDbContext dbContext) : IDatabaseHealthChecker
{
    public string ProviderName => dbContext.Database.ProviderName ?? "Microsoft.EntityFrameworkCore.SqlServer";

    public Task<bool> CanConnectAsync(CancellationToken cancellationToken) =>
        dbContext.Database.CanConnectAsync(cancellationToken);
}
