namespace SmartCampus.Application.Features.Tours.VideoMode;

/// <summary>The marks as stored: they belong to the one fallback video they were set for.</summary>
public sealed record FallbackVideoMarksData(string VideoUrl, IReadOnlyList<FallbackVideoMark> Marks);
