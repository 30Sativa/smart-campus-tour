using FluentValidation;

namespace SmartCampus.Application.Features.StaffNotifications.Queries.ListStaffNotifications;

public sealed class ListStaffNotificationsQueryValidator : AbstractValidator<ListStaffNotificationsQuery>
{
    public const int MaxSize = 50;

    public ListStaffNotificationsQueryValidator() => RuleFor(query => query.Size).InclusiveBetween(1, MaxSize);
}
