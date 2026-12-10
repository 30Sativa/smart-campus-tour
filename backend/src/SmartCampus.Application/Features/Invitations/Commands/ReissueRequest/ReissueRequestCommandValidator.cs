using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ReissueRequest;

public sealed class ReissueRequestCommandValidator : AbstractValidator<ReissueRequestCommand>
{
    public ReissueRequestCommandValidator()
    {
        RuleFor(c => c.Input.RequestId).NotEmpty();
        RuleFor(c => c.Input.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Input.Reason).Must((c, reason) => reason is not null &&
                (c.Reject ? InvitationReissueRequests.RejectReasons : InvitationReissueRequests.Reasons).Contains(reason))
            .WithMessage("Chọn một lý do trong danh sách.");
    }
}
