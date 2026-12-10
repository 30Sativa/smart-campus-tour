using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ManageInvitation;

public sealed class ManageInvitationCommandValidator : AbstractValidator<ManageInvitationCommand>
{
    public ManageInvitationCommandValidator()
    {
        RuleFor(c => c.Request.RequestId).NotEmpty();
        RuleFor(c => c.Request.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        When(c => c.Operation == "issue", () => RuleFor(c => c.Request.ExpectedTourRowVersion).Must(RowVersionToken.IsValid));
    }
}
