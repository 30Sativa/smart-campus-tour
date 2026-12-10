using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.StudentTour;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// ADR-0080 amendment: the narration Viewers hear at the current stop, for the Operator's recorder to mix into the
/// fallback recording. <see cref="AudioUrl"/> is the same file the Student page plays (the POI's own file, or the
/// server voice's <c>/api/narration-audio/...</c>, ADR-0081). <see cref="StartsAt"/> is the narration clock's start
/// (docs/architecture.md), null when the arrival time is unknown; <see cref="ServerTime"/> lets the page place it on its
/// own clock.
/// </summary>
public sealed record TourNarrationNowView(Guid PoiId, string AudioUrl, DateTimeOffset? StartsAt, DateTimeOffset ServerTime);
