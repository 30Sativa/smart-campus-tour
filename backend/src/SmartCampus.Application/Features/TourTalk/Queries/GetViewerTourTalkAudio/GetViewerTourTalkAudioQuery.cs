using MediatR;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetTourTalk;

/// <summary>A Staff voice clip, for a Viewer of the Tour.</summary>
public sealed record GetViewerTourTalkAudioQuery(Guid TourId, string? SessionToken, Guid MessageId) : IRequest<TourTalkAudio>;
