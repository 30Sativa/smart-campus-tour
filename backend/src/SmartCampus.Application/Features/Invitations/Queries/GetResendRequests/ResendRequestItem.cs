using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Invitations.Queries.GetResendRequests;

public sealed record ResendRequestItem(Guid RequestId, Guid RegistrationId, Guid InvitationId, int RowNumber, string DisplayName,
    DateTimeOffset RequestedAt, string TourName, DateTimeOffset TourStartAt, bool CanReview);
