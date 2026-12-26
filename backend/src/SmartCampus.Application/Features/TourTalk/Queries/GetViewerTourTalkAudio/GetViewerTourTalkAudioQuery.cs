using MediatR;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetViewerTourTalkAudio;

/// <summary>A Staff voice clip, for a Viewer of the Tour.</summary>
public sealed record GetViewerTourTalkAudioQuery(Guid TourId, string? SessionToken, Guid MessageId) : IRequest<TourTalkAudio>;
