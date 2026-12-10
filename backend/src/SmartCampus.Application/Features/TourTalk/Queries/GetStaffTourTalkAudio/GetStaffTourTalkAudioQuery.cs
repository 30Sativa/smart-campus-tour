using MediatR;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetTourTalk;

/// <summary>A Staff voice clip, for any Staff following the Tour.</summary>
public sealed record GetStaffTourTalkAudioQuery(Guid TourId, Guid MessageId) : IRequest<TourTalkAudio>;
