using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Invitations;

namespace SmartCampus.Application.Features.Representative.Queries.Notifications;

public sealed class ListRepresentativeNotificationsQueryValidator : AbstractValidator<ListRepresentativeNotificationsQuery>
{
    public const int MaxSize = 50;

    public ListRepresentativeNotificationsQueryValidator() => RuleFor(query => query.Size).InclusiveBetween(1, MaxSize);
}
