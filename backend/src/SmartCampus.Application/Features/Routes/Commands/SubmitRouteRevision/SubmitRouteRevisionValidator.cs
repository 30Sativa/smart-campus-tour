using FluentValidation;

namespace SmartCampus.Application.Features.Routes.Commands.SubmitRouteRevision;

public sealed class SubmitRouteRevisionValidator : AbstractValidator<SubmitRouteRevisionCommand>
{
    public SubmitRouteRevisionValidator()
    {
        RuleFor(c => c.RouteId).NotEmpty(); RuleFor(c => c.RevisionId).NotEmpty();
        RuleFor(c => c.Request.RequestId).NotEmpty(); RuleFor(c => c.Request.ExpectedCurrentRevision).GreaterThan(0);
    }
}
