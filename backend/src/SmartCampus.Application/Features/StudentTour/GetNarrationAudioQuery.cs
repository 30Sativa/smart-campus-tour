using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>
/// ADR-0081: the spoken file of an approved (or since superseded) narration revision. Its text never changes once
/// approved, so the file is the same for every request. A draft is never spoken: it reads as not found.
/// </summary>
public sealed record GetNarrationAudioQuery(Guid NarrationRevisionId) : IQuery<NarrationAudioFile>;
