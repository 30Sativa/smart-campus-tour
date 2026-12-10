using System.Text.Json;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

public sealed record ReissueRequestView(string State, string Reason, DateTimeOffset RequestedAt, DateTimeOffset? DecidedAt,
    string? RejectReason);
