using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

public sealed record InvitationReadModel(IReadOnlyList<Invitation> Invitations, Tour Tour,
    GroupRegistration Registration, IReadOnlyList<AuditLog> Audits,
    IReadOnlyDictionary<Guid, ViewerSessionSummary> Sessions);
