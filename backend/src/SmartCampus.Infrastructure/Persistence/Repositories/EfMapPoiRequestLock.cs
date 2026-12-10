using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfMapPoiRequestLock(ApplicationDbContext dbContext) : IMapPoiRequestLock
{
    public Task LockRequestAsync(Guid actorUserId, Guid requestId, string operation, CancellationToken cancellationToken) =>
        SqlAppLock.AcquireAsync(
            dbContext,
            $"map-poi:{operation}:{actorUserId:D}:{requestId:D}",
            51020,
            "Could not acquire idempotency lock.",
            cancellationToken);
}
