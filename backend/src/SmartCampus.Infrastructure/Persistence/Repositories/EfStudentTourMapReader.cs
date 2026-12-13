using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfStudentTourMapReader(ApplicationDbContext context) : IStudentTourMapReader
{
    public Task<StudentTourMapPackage?> FindMapPackageAsync(Guid tourId, CancellationToken ct) =>
        context.Tours.AsNoTracking()
            .Where(t => t.Id == tourId && t.RouteRevisionId != null)
            .Select(t => new StudentTourMapPackage(t.RouteRevision!.MapVersion.PackageBytes,
                t.RouteRevision!.MapVersion.ImageFileName, t.RouteRevision!.MapVersion.PackageSha256))
            .SingleOrDefaultAsync(ct);
}
