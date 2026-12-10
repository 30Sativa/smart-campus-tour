using MediatR;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetTourTalk;

/// <summary>ADR-0070: every Staff may follow a Tour's conversation; only its Operator may send (<see cref="TourTalkFeed.CanSend"/>).</summary>
public sealed record GetStaffTourTalkQuery(Guid TourId, Guid Actor, Guid? Epoch, long After) : IRequest<TourTalkFeed>;
