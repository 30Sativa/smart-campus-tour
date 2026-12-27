using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.StudentTour.Queries.GetNarrationAudio;

/// <summary>
/// ADR-0081: the spoken file of an approved (or since superseded) narration revision. Its text never changes once
/// approved, so the file is the same for every request. A draft is never spoken: it reads as not found.
/// </summary>
public sealed record GetNarrationAudioQuery(Guid NarrationRevisionId) : IQuery<NarrationAudioFile>;
