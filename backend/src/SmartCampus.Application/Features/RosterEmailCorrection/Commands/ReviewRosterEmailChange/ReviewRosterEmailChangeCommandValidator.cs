using SmartCampus.Application.Common.Models;
using System.Text.Json;
using System.Security.Cryptography;
using System.Text;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Invitations;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Commands;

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
