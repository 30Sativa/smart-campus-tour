using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

public sealed record InvitationDetails(bool Enabled, bool CanIssue, IReadOnlyList<InvitationItem> Items);
