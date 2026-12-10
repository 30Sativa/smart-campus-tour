using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>ADR-0072: the Operator's WHIP address and token to speak live to the Tour's Viewers. Read-only: not an ICommand.</summary>
public sealed record GetStaffGuideVoiceAccessQuery(Guid TourId, Guid Actor) : IRequest<GuideVoiceAccess>;
