using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.TechnicalEvidence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed class RecordRouteTestRunValidator : AbstractValidator<RecordRouteTestRunCommand>
{
    public RecordRouteTestRunValidator()
    {
        RuleFor(c => c.RouteId).NotEmpty(); RuleFor(c => c.RevisionId).NotEmpty();
        RuleFor(c => c.Request.RequestId).NotEmpty(); RuleFor(c => c.Request.RobotCode).NotEmpty().MaximumLength(100);
        RuleFor(c => c.Request.ParticipatingStaffUserId).NotEmpty();
        RuleFor(c => c.Request.ResultCode).Must(v => v is "PASS" or "FAIL" or "pass" or "fail" or "Pass" or "Fail");
        RuleFor(c => c.Request.EvidenceNote).NotEmpty().MaximumLength(2000);
        RuleFor(c => c.Request.FailureReason).MaximumLength(1000);
        RuleFor(c => c).Must(c => c.Request.ResultCode.ToUpperInvariant() != "PASS" ||
            c.Request.AllStopsReached && c.Request.SafelyStopped && c.Request.LocalizationPassed)
            .WithMessage("PASS requires all stops reached, localization passed and safe stop observed.");
        RuleFor(c => c).Must(c => c.Request.ResultCode.ToUpperInvariant() != "FAIL" ||
            !string.IsNullOrWhiteSpace(c.Request.FailureReason) &&
            (!c.Request.AllStopsReached || !c.Request.SafelyStopped || !c.Request.LocalizationPassed))
            .WithMessage("FAIL requires a reason and at least one failed route observation.");
    }
}
