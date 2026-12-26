using FluentValidation;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Commands.ReviewRosterEmailChange;

public sealed class ReviewRosterEmailChangeCommandValidator : AbstractValidator<ReviewRosterEmailChangeCommand>
{
    public ReviewRosterEmailChangeCommandValidator()
    {
        RuleFor(c => c.EmailChangeRequestId).NotEmpty();
        RuleFor(c => c.StaffUserId).NotEmpty();
        RuleFor(c => c.Decision).Must(value => value is "accept" or "reject");
        RuleFor(c => c.Request.RequestId).NotEmpty();
        RuleFor(c => c.Request.ExpectedRequestRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Request.ExpectedTourRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Request.ExpectedRegistrationRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Request.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        When(c => c.Decision == "reject", () => RuleFor(c => c.Request.Reason).NotEmpty().MaximumLength(1000));
    }
}
