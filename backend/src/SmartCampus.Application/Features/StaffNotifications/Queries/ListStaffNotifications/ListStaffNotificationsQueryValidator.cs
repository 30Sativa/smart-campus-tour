using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.StaffNotifications;

public sealed class ListStaffNotificationsQueryValidator : AbstractValidator<ListStaffNotificationsQuery>
{
    public const int MaxSize = 50;

    public ListStaffNotificationsQueryValidator() => RuleFor(query => query.Size).InclusiveBetween(1, MaxSize);
}
