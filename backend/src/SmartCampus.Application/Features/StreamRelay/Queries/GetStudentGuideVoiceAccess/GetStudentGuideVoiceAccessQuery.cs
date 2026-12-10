using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>ADR-0072: a Viewer's WHEP address and token to hear the guide live. Same session rules as Tour talk. Read-only.</summary>
public sealed record GetStudentGuideVoiceAccessQuery(Guid TourId, string? SessionToken) : IRequest<GuideVoiceAccess>;
