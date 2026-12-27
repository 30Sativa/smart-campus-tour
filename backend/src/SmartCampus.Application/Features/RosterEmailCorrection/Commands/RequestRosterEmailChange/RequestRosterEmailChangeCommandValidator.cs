using FluentValidation;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Commands.RequestRosterEmailChange;

public sealed class RequestRosterEmailChangeCommandValidator : AbstractValidator<RequestRosterEmailChangeCommand>
{
    public RequestRosterEmailChangeCommandValidator()
    {
        RuleFor(c => c.RegistrationId).NotEmpty();
        RuleFor(c => c.RowId).NotEmpty();
        RuleFor(c => c.RepresentativeUserId).NotEmpty();
        RuleFor(c => c.Request.RequestId).NotEmpty();
        RuleFor(c => c.Request.ProposedEmail).NotEmpty().MaximumLength(254).Must(RegistrationEmail.IsValid);
        RuleFor(c => c.Request.ExpectedTourRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Request.ExpectedRegistrationRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Request.ExpectedRowVersion).Must(RowVersionToken.IsValid);
    }
}
