using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Invitations.Commands.DeliverEmail;

public sealed record ClaimRevokeNoticeCommand(Guid AttemptId, bool Interrupted) : IRegistrationMutationCommand<InvitationRevokedEmail?>;
