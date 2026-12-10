using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations.Commands.DeliverEmail;

public sealed record RecordEmailResultCommand(Guid AttemptId, string Status, string Code) : IRegistrationMutationCommand<Unit>;
