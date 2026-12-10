using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ManageInvitation;

public sealed record ManageInvitationCommand(Guid RegistrationId, Guid? InvitationId, Guid Actor, Guid? Owner,
    string Operation, InvitationRequest Request) : IRegistrationMutationCommand<Unit>;
