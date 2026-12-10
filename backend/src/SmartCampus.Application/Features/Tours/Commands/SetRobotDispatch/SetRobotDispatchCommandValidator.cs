using SmartCampus.Application.Common.Models;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SetRobotDispatch;

public sealed class SetRobotDispatchCommandValidator : AbstractValidator<SetRobotDispatchCommand>
{
    public SetRobotDispatchCommandValidator()
    {
        RuleFor(c => c.RobotId).NotEmpty();
        RuleFor(c => c.Actor).NotEmpty();
        RuleFor(c => c.Request).NotNull();
        When(c => c.Request is not null, () =>
        {
            RuleFor(c => c.Request.RequestId).NotEmpty();
            RuleFor(c => c.Request.ExpectedRowVersion).Must(RowVersionToken.IsValid);
            RuleFor(c => c.Request.Enabled).NotNull();
            RuleFor(c => c.Request.Reason).NotEmpty().Must(v => !string.IsNullOrWhiteSpace(v)).MaximumLength(1000);
            RuleFor(c => c.Request.EvidenceRef).MaximumLength(500);
            When(c => c.Request.Enabled == true, () =>
                RuleFor(c => c.Request.EvidenceRef).NotEmpty().Must(v => !string.IsNullOrWhiteSpace(v)));
        });
    }
}
