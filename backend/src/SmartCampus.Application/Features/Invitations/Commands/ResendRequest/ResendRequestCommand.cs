using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ResendRequest;

/// <summary>ADR-0089: <c>Reject</c> false is the Representative, past the limit, asking Staff to resend; true is Staff turning it down.</summary>
public sealed record ResendRequestCommand(Guid RegistrationId, Guid InvitationId, Guid Actor, Guid? Owner, bool Reject,
    ResendRequestInput Input) : IRegistrationMutationCommand<Unit>;
