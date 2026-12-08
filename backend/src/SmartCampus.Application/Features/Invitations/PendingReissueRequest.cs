using System.Text.Json;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

/// <summary>A pending request with its invitation, roster row, registration and Tour loaded (read-only).</summary>
public sealed record PendingReissueRequest(AuditLog Request, Invitation Invitation);
