using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Invitations;

namespace SmartCampus.Application.Features.Representative.Queries.Notifications;

public sealed record ListRepresentativeNotificationsQuery(Guid Owner, int Size) : IQuery<IReadOnlyList<RepresentativeNotification>>;
