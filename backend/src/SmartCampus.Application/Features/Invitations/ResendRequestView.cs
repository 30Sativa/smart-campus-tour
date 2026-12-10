using System.Text.Json;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

public sealed record ResendRequestView(string State, DateTimeOffset RequestedAt, DateTimeOffset? DecidedAt, string? RejectReason);
