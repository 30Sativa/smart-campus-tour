using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.RecordPoiVerification;

public sealed class RecordPoiVerificationCommandValidator : AbstractValidator<RecordPoiVerificationCommand>
{
    public RecordPoiVerificationCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.RevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.ExpectedRevisionNumber).Equal(command => command.RevisionNumber);
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
        RuleFor(command => command.Request.RobotCode).NotEmpty().MaximumLength(100);
        RuleFor(command => command.Request.ResultCode).Must(value => value is "PASS" or "FAIL" or "Pass" or "Fail" or "pass" or "fail");
        RuleFor(command => command.Request.EvidenceNote).NotEmpty().MaximumLength(2000);
        RuleFor(command => command.Request.Reason).MaximumLength(1000);
    }
}
