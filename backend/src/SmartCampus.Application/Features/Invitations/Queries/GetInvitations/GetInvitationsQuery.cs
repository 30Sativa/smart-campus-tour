using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Invitations.Models;

namespace SmartCampus.Application.Features.Invitations.Queries.GetInvitations;

public sealed record GetInvitationsQuery(Guid RegistrationId, Guid? Owner) : IQuery<InvitationDetails>;
