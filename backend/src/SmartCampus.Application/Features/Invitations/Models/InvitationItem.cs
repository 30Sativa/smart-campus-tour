using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

public sealed record InvitationItem(Guid Id, int RowNumber, string RowType, string DisplayName, string Email,
    string RowVersion, int AccessVersion, DateTimeOffset ExpiresAt, DateTimeOffset? RevokedAt,
    string EmailStatus, DateTimeOffset? LastEmailAt, bool CanSend, bool CanReissue, bool CanRevoke,
    string ViewerPresence, DateTimeOffset? FirstEnteredAt, DateTimeOffset? LastSeenAt, DateTimeOffset? SessionExpiresAt,
    ReissueRequestView? ReissueRequest, bool CanRequestReissue, bool CanRejectReissueRequest,
    ResendRequestView? ResendRequest = null, int? ResendsLeft = null, DateTimeOffset? ResendLimitResetAt = null,
    bool CanRequestResend = false, bool CanRejectResendRequest = false);
