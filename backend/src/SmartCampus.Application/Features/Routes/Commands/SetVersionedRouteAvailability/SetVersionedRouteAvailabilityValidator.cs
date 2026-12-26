using FluentValidation;

namespace SmartCampus.Application.Features.Routes.Commands.SetVersionedRouteAvailability;

public sealed class SetVersionedRouteAvailabilityValidator : AbstractValidator<SetVersionedRouteAvailabilityCommand>
{
    public SetVersionedRouteAvailabilityValidator()
    {
        RuleFor(c => c.RouteId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.Request).NotNull();
        When(c => c.Request is not null, () =>
        {
            RuleFor(c => c.Request.RequestId).NotEmpty();
            RuleFor(c => c.Request.ExpectedRowVersion).Must(LegacyRouteRevision.IsValid);
        });
    }
}
