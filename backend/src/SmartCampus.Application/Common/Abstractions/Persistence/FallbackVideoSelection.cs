namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// The newest <c>FALLBACK_VIDEO_POI_SELECTED</c> event (its id and data) when no video switch came after it, and the
/// newest <c>FALLBACK_VIDEO_MARKS_SET</c> data (which may belong to an older video).
/// </summary>
public sealed record FallbackVideoSelection(string VideoUrl, long? SelectionEventId, string? SelectionJson, string? MarksJson);
