using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations.Models;

public sealed record InvitationReadModel(IReadOnlyList<Invitation> Invitations, Tour Tour,
    GroupRegistration Registration, IReadOnlyList<AuditLog> Audits,
    IReadOnlyDictionary<Guid, ViewerSessionSummary> Sessions);
