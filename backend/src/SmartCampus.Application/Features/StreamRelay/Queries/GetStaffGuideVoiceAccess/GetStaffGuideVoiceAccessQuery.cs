using MediatR;

namespace SmartCampus.Application.Features.StreamRelay.Queries.GetStaffGuideVoiceAccess;

/// <summary>ADR-0072: the Operator's WHIP address and token to speak live to the Tour's Viewers. Read-only: not an ICommand.</summary>
public sealed record GetStaffGuideVoiceAccessQuery(Guid TourId, Guid Actor) : IRequest<GuideVoiceAccess>;
