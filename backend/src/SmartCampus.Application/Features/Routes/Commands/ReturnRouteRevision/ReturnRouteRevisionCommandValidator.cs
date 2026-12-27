using FluentValidation;

namespace SmartCampus.Application.Features.Routes.Commands.ReturnRouteRevision;

public sealed class ReturnRouteRevisionCommandValidator : AbstractValidator<ReturnRouteRevisionCommand>
{
    public ReturnRouteRevisionCommandValidator()
    {
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.RevisionId).NotEmpty();
        RuleFor(c => c.Request.Reason)
            .Must(reason => (reason?.Trim().Length ?? 0) >= RouteRevisionReturns.MinReasonLength)
            .WithMessage($"Lý do trả lại cần ít nhất {RouteRevisionReturns.MinReasonLength} ký tự.")
            .Must(reason => (reason?.Trim().Length ?? 0) <= RouteRevisionReturns.MaxReasonLength)
            .WithMessage($"Lý do trả lại tối đa {RouteRevisionReturns.MaxReasonLength} ký tự.");
    }
}
