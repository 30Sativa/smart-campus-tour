namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface ITourHeadControlReader
{
    Task<TourHeadControlView?> GetAsync(Guid tourId, CancellationToken cancellationToken);
}
