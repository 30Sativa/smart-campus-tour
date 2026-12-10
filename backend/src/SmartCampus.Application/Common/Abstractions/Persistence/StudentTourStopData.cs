using SmartCampus.Application.Common.Abstractions.Assistant;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <param name="Position">The stop's stored pose; null when the reader does not know it.</param>
public sealed record StudentTourStopData(int Order, Guid PoiId, string Name, string? Description, string? NarrationText,
    string? AudioUrl, int? NarrationSeconds, int DwellSeconds, Guid? NarrationRevisionId = null,
    StudentTourPosition? Position = null);
