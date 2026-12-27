using MediatR;

namespace SmartCampus.Application.Features.StreamRelay.Queries.GetStudentGuideVoiceAccess;

/// <summary>ADR-0072: a Viewer's WHEP address and token to hear the guide live. Same session rules as Tour talk. Read-only.</summary>
public sealed record GetStudentGuideVoiceAccessQuery(Guid TourId, string? SessionToken) : IRequest<GuideVoiceAccess>;
