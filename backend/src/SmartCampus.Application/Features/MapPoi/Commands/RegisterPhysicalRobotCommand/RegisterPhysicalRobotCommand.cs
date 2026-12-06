using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>ADR-0085: the server allocates the robot code; a <c>robotCode</c> an older client still sends is ignored.</summary>
public sealed record RegisterPhysicalRobotRequest(string DisplayName);

public sealed record RegisterPhysicalRobotCommand(Guid ActorUserId, RegisterPhysicalRobotRequest Request)
    : ICommand<PhysicalRobotOption>;

public sealed class RegisterPhysicalRobotCommandValidator : AbstractValidator<RegisterPhysicalRobotCommand>
{
    public RegisterPhysicalRobotCommandValidator()
    {
        RuleFor(command => command.Request.DisplayName).ApplyRobotDisplayNameRules();
        RuleFor(command => command.ActorUserId).NotEmpty();
    }
}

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

/// <summary>
/// ADR-0085: the next code is <c>amr_</c> + (highest number among codes like <c>amr_01</c>, <c>amr-04</c>, <c>AMR.7</c>) + 1,
/// at least two digits. Every existing row counts, retired ones too, so a number is never handed out twice.
/// </summary>
public static partial class RobotCodeAllocator
{
    public const string Prefix = "amr_";

    public static string Next(IEnumerable<string> existingCodes)
    {
        long highest = 0;
        foreach (var code in existingCodes)
        {
            var match = AmrCode().Match(code ?? string.Empty);
            if (match.Success && long.TryParse(match.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var number))
                highest = Math.Max(highest, number);
        }
        return Prefix + (highest + 1).ToString("D2", CultureInfo.InvariantCulture);
    }

    [GeneratedRegex(@"^amr[_\-.]?(\d+)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex AmrCode();
}

public sealed class RegisterPhysicalRobotCommandHandler(
    IPhysicalRobotRepository repository,
    TimeProvider timeProvider)
    : IRequestHandler<RegisterPhysicalRobotCommand, PhysicalRobotOption>
{
    public const int MaxAttempts = 3;
    public const string CodeTakenMessage = "Mã robot vừa được cấp cho một robot khác. Bấm Đăng ký robot lại.";

    public async Task<PhysicalRobotOption> Handle(RegisterPhysicalRobotCommand command, CancellationToken cancellationToken)
    {
        var displayName = command.Request.DisplayName.Trim();
        // Two registrations at once can compute the same code; UQ_Robots_RobotCode lets one through and the other recomputes.
        for (var attempt = 0; attempt < MaxAttempts; attempt++)
        {
            var robotCode = RobotCodeAllocator.Next(await repository.ListRobotCodesAsync(cancellationToken));
            var robot = new Robot
            {
                Id = Guid.NewGuid(),
                RobotCode = robotCode,
                DisplayName = displayName,
                SourceType = "PHYSICAL",
                CredentialHash = null,
                IsDispatchEnabled = false,
                NeedsInspection = false,
                CurrentTourId = null,
                LastAssignedAt = null,
                CreatedAt = timeProvider.GetUtcNow(),
                UpdatedAt = null
            };
            var audit = new AuditLog
            {
                ActorUserId = command.ActorUserId,
                RobotId = robot.Id,
                Action = "PHYSICAL_ROBOT_REGISTERED",
                EntityType = "Robot",
                EntityId = robot.Id.ToString("D"),
                ResultCode = "SUCCESS",
                DataJson = JsonSerializer.Serialize(new { robotCode }),
                OccurredAt = robot.CreatedAt,
                Robot = robot
            };
            if (await repository.TryInsertRegisteredRobotAsync(robot, audit, cancellationToken))
                return new PhysicalRobotOption(robot.Id, robot.RobotCode, robot.DisplayName);
        }
        throw new ConflictException(CodeTakenMessage, "ROBOT_CODE_CONFLICT");
    }
}
