namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface ITourTalkReader
{
    Task<TourTalkTour?> GetTourAsync(Guid tourId, CancellationToken ct);

    /// <summary>Null when the session does not admit the browser to this Tour.</summary>
    Task<TourTalkViewer?> FindViewerAsync(Guid tourId, byte[] tokenHash, DateTimeOffset now, CancellationToken ct);
}
