using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Invitations;

namespace SmartCampus.Application.Features.Representative.Queries.Notifications;

/// <summary>
/// One Staff decision on something the Representative asked for or depends on, read from the append-only audit log
/// and scoped to the Representative's own registrations. <see cref="Action"/> is the audit action code (the web words
/// it); <see cref="RegistrationId"/> is what the Representative opens. <see cref="RowName"/> is the invitee's display
/// name on the Representative's own roster. <see cref="Reason"/> is a fixed reason code, only for a rejected new-code
/// request (ADR-0086); free text and email addresses are never returned.
/// </summary>
public sealed record RepresentativeNotification(long Id, DateTimeOffset OccurredAt, string Action, string? ResultCode,
    Guid RegistrationId, string TourName, DateTimeOffset TourScheduledStartAt, string GroupName, string? RowName, string? Reason);
