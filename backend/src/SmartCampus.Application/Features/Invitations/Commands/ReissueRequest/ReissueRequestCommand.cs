using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ReissueRequest;

/// <summary>ADR-0086: <c>Reject</c> false is the Representative asking for a new code; true is Staff turning it down.</summary>
public sealed record ReissueRequestCommand(Guid RegistrationId, Guid InvitationId, Guid Actor, Guid? Owner, bool Reject,
    ReissueRequestInput Input) : IRegistrationMutationCommand<Unit>;
