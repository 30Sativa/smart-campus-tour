using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Invitations.Queries.GetReissueRequests;

/// <summary>ADR-0086: pending Representative requests for a new code, oldest first, for the Staff work queue.</summary>
public sealed record GetReissueRequestsQuery : IQuery<IReadOnlyList<ReissueRequestItem>>;
