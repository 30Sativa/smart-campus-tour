namespace SmartCampus.Application.Common.Abstractions.TourTalk;

/// <summary>
/// In-memory Tour talk store abstraction (ADR-0070). Implemented in Infrastructure as a single-instance store.
/// </summary>
public interface ITourTalkStore
{
    Guid Epoch { get; }

    TourTalkEntry AddStaff(
        Guid tourId,
        Guid staffUserId,
        string? staffName,
        string? text,
        byte[]? audio,
        string? audioType,
        int? audioDurationMs);

    TourTalkEntry AddViewer(
        Guid tourId,
        Guid rosterRowId,
        string viewerName,
        string? viewerClass,
        string viewerRowType,
        string text);

    (long LastSeq, IReadOnlyList<TourTalkEntry> Entries) Read(
        Guid tourId,
        Guid? epoch,
        long afterSeq,
        Func<TourTalkEntry, bool> filter);

    TourTalkEntry? Find(Guid tourId, Guid messageId);
}
