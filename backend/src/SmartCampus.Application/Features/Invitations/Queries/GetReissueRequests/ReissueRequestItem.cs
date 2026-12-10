using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Invitations.Queries.GetReissueRequests;

public sealed record ReissueRequestItem(Guid RequestId, Guid RegistrationId, Guid InvitationId, int RowNumber, string DisplayName,
    string Reason, DateTimeOffset RequestedAt, string TourName, DateTimeOffset TourStartAt, bool CanReview);
