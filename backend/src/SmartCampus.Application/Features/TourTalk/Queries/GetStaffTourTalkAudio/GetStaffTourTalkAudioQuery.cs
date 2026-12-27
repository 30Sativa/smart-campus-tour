using MediatR;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetStaffTourTalkAudio;

/// <summary>A Staff voice clip, for any Staff following the Tour.</summary>
public sealed record GetStaffTourTalkAudioQuery(Guid TourId, Guid MessageId) : IRequest<TourTalkAudio>;
