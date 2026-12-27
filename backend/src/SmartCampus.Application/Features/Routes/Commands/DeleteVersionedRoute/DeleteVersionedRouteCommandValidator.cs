using FluentValidation;

namespace SmartCampus.Application.Features.Routes.Commands.DeleteVersionedRoute;

public sealed class DeleteVersionedRouteCommandValidator : AbstractValidator<DeleteVersionedRouteCommand>
{
    public DeleteVersionedRouteCommandValidator()
    {
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.RouteId).NotEmpty();
    }
}
