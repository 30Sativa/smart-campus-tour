using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ChangePhysicalRobotMapAssignmentValidator : AbstractValidator<ChangePhysicalRobotMapAssignmentCommand>
{
    public ChangePhysicalRobotMapAssignmentValidator()
    {
        RuleFor(x => x.RobotId).NotEmpty();
        RuleFor(x => x.ActorUserId).NotEmpty();
        RuleFor(x => x.RequestId).NotEmpty();
        RuleFor(x => x.ExpectedRowVersion).Must(IsCanonicalRowVersion)
            .WithMessage("ExpectedRowVersion must be a base64 SQL rowversion.");
        RuleFor(x => x.MapVersionId).Must(value => value is null || value != Guid.Empty);
    }

    private static bool IsCanonicalRowVersion(string? value)
    {
        if (!RowVersionToken.IsValid(value)) return false;
        return string.Equals(RowVersionToken.Encode(Convert.FromBase64String(value!)), value, StringComparison.Ordinal);
    }
}
