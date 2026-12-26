using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.ResubmitPoiSamePose;

public sealed class ResubmitPoiSamePoseCommandValidator : AbstractValidator<ResubmitPoiSamePoseCommand>
{
    public ResubmitPoiSamePoseCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
