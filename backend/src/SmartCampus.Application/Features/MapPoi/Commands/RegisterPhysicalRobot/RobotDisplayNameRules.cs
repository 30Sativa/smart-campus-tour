using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;

public static class RobotDisplayNameRules
{
    public const int MaxLength = 150;

    /// <summary>Shared by registration and rename: required after trimming, at most 150 characters.</summary>
    public static IRuleBuilderOptions<T, string> ApplyRobotDisplayNameRules<T>(this IRuleBuilder<T, string> rule) =>
        rule.Must(name => !string.IsNullOrWhiteSpace(name?.Trim()))
            .WithMessage("DisplayName is required.")
            .Must(name => name is not null && name.Trim().Length <= MaxLength)
            .WithMessage("DisplayName must be at most 150 characters.");
}
