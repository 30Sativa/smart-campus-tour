using FluentValidation;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.RegistrationReview.Commands.ReviewRosterRow;

public sealed class ReviewRosterRowCommandValidator : AbstractValidator<ReviewRosterRowCommand>
{
    public ReviewRosterRowCommandValidator()
    {
        RuleFor(c => c.RegistrationId).NotEmpty();
        RuleFor(c => c.RowId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.Decision).Must(value => value is "accept" or "reject");
        RuleFor(c => c.Request.RequestId).NotEmpty();
        RuleFor(c => c.Request.ExpectedRegistrationRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Request.ExpectedTourRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Request.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        When(c => c.Decision == "reject", () => RuleFor(c => c.Request.Reason).NotEmpty().MaximumLength(1000));
    }
}
