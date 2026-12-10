using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Invitations.Queries.GetResendRequests;

/// <summary>ADR-0089: pending Representative requests for Staff to resend an invitation, oldest first.</summary>
public sealed record GetResendRequestsQuery : IQuery<IReadOnlyList<ResendRequestItem>>;
