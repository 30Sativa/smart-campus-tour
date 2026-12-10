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
