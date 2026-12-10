using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourTalk.Commands.SendStaffTalkMessage;

/// <summary>
/// ADR-0070: the Operator of the Tour says something to every Viewer, as text, a recorded voice clip, or both.
/// In-memory only: deliberately not ICommand, so no SQL transaction is opened for a message.
/// </summary>
public sealed record SendStaffTalkMessageCommand(Guid TourId, Guid Actor, string? Text, byte[]? Audio, string? AudioContentType,
    int? AudioDurationMs) : IRequest<TourTalkMessageView>;
