using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ResendRequest;

public sealed class ResendRequestCommandValidator : AbstractValidator<ResendRequestCommand>
{
    public ResendRequestCommandValidator()
    {
        RuleFor(c => c.Input.RequestId).NotEmpty();
        RuleFor(c => c.Input.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        When(c => c.Reject, () => RuleFor(c => c.Input.Reason)
            .Must(reason => reason is not null && InvitationResendRequests.RejectReasons.Contains(reason))
            .WithMessage("Chọn một lý do trong danh sách."));
    }
}
