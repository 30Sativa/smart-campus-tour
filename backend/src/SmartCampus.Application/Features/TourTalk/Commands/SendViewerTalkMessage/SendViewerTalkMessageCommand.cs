using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;

namespace SmartCampus.Application.Features.TourTalk.Commands.SendViewerTalkMessage;

/// <summary>
/// ADR-0070: a Viewer answers the Operator in text. Only the Tour's Staff read it; other Viewers never do.
/// In-memory only, like the Staff side.
/// </summary>
public sealed record SendViewerTalkMessageCommand(Guid TourId, string? SessionToken, string Text) : IRequest<TourTalkMessageView>;
