using System.Text.Json;
using FluentValidation.TestHelper;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.RegisterPhysicalRobot;
using SmartCampus.Application.Features.MapPoi.Commands.RenamePhysicalRobot;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class PhysicalRobotRegistrationTests
{
    private static readonly Guid ActorId = Guid.NewGuid();
    private static readonly DateTimeOffset Now = new(2026, 10, 29, 4, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Allocator_starts_at_amr_01_when_there_is_no_robot() =>
        Assert.Equal("amr_01", RobotCodeAllocator.Next([]));

    [Fact]
    public void Allocator_continues_after_the_live_codes_whatever_their_separator() =>
        Assert.Equal("amr_05", RobotCodeAllocator.Next(["amr_01", "amr_02", "amr_03", "amr-04", "claude-test-01"]));

    [Fact]
    public void Allocator_is_case_insensitive() =>
        Assert.Equal("amr_10", RobotCodeAllocator.Next(["AMR_09"]));

    [Fact]
    public void Allocator_lets_the_number_grow_past_two_digits() =>
        Assert.Equal("amr_100", RobotCodeAllocator.Next(["amr_99", "amr_7"]));

    [Theory]
    [InlineData("claude-test-01")]
    [InlineData("amr-x")]
    [InlineData("amrx_5")]
    [InlineData("amr_")]
    [InlineData("robot_01")]
    [InlineData("amr_05b")]
    [InlineData("")]
    public void Allocator_ignores_codes_outside_the_pattern(string code) =>
        Assert.Equal("amr_03", RobotCodeAllocator.Next([code, "amr.02"]));

    [Fact]
    public void Validator_requires_a_trimmed_name_of_at_most_150_characters()
    {
        var validator = new RegisterPhysicalRobotCommandValidator();
        var valid = new RegisterPhysicalRobotCommand(ActorId, new RegisterPhysicalRobotRequest($"  {new string('N', 150)}  "));
        var blank = valid with { Request = new RegisterPhysicalRobotRequest("   ") };
        var tooLong = valid with { Request = new RegisterPhysicalRobotRequest(new string('N', 151)) };

        Assert.True(validator.TestValidate(valid).IsValid);
        Assert.True(validator.TestValidate(blank).ShouldHaveValidationErrorFor(command => command.Request.DisplayName).Any());
        Assert.True(validator.TestValidate(tooLong).ShouldHaveValidationErrorFor(command => command.Request.DisplayName).Any());
    }

    [Fact]
    public async Task Handler_creates_only_unassigned_physical_identity_with_the_allocated_code_and_audit()
    {
        var repository = new PhysicalRobotRepository(["amr_01", "amr_02", "amr_03", "amr-04", "claude-test-01"]);
        var handler = new RegisterPhysicalRobotCommandHandler(repository, new FixedTimeProvider(Now));

        var result = await handler.Handle(new RegisterPhysicalRobotCommand(ActorId,
            new RegisterPhysicalRobotRequest("  Main Robot  ")), default);

        var robot = Assert.Single(repository.Inserted).Robot;
        var audit = Assert.Single(repository.Inserted).Audit;
        Assert.Equal(robot.Id, result.Id);
        Assert.Equal("amr_05", result.RobotCode);
        Assert.Equal("amr_05", robot.RobotCode);
        Assert.Equal("Main Robot", result.DisplayName);
        Assert.Equal("PHYSICAL", robot.SourceType);
        Assert.Null(robot.CredentialHash);
        Assert.False(robot.IsDispatchEnabled);
        Assert.False(robot.NeedsInspection);
        Assert.Null(robot.CurrentTourId);
        Assert.Null(robot.LastAssignedAt);
        Assert.Equal(Now, robot.CreatedAt);
        Assert.Equal(ActorId, audit.ActorUserId);
        Assert.Equal(robot.Id, audit.RobotId);
        Assert.Equal(Now, audit.OccurredAt);
        Assert.Equal("PHYSICAL_ROBOT_REGISTERED", audit.Action);
        Assert.Equal("amr_05", JsonDocument.Parse(audit.DataJson!).RootElement.GetProperty("robotCode").GetString());
    }

    [Fact]
    public async Task Handler_counts_retired_robots_so_a_number_is_never_reused()
    {
        // The repository lists every row; a retired amr_07 is still in it.
        var repository = new PhysicalRobotRepository(["amr_01", "amr_07"]);
        var handler = new RegisterPhysicalRobotCommandHandler(repository, new FixedTimeProvider(Now));

        var result = await handler.Handle(new RegisterPhysicalRobotCommand(ActorId, new RegisterPhysicalRobotRequest("Robot")), default);

        Assert.Equal("amr_08", result.RobotCode);
    }

    [Fact]
    public async Task A_robot_code_sent_by_an_older_client_is_ignored()
    {
        var request = JsonSerializer.Deserialize<RegisterPhysicalRobotRequest>(
            """{"robotCode":"my_own_code","displayName":"Robot"}""", new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        var repository = new PhysicalRobotRepository([]);
        var handler = new RegisterPhysicalRobotCommandHandler(repository, new FixedTimeProvider(Now));

        var result = await handler.Handle(new RegisterPhysicalRobotCommand(ActorId, request), default);

        Assert.Equal("Robot", request.DisplayName);
        Assert.Equal("amr_01", result.RobotCode);
    }

    [Fact]
    public async Task Handler_recomputes_when_another_registration_took_the_code_first()
    {
        var repository = new PhysicalRobotRepository(["amr_01"]);
        // Another Technical Staff saves amr_02 between our read and our insert.
        repository.BeforeInsert = attempt => { if (attempt == 1) repository.Codes.Add("amr_02"); };
        var handler = new RegisterPhysicalRobotCommandHandler(repository, new FixedTimeProvider(Now));

        var result = await handler.Handle(new RegisterPhysicalRobotCommand(ActorId, new RegisterPhysicalRobotRequest("Robot")), default);

        Assert.Equal("amr_03", result.RobotCode);
        Assert.Equal(new[] { "amr_02", "amr_03" }, repository.Attempts);
        Assert.Equal("amr_03", Assert.Single(repository.Inserted).Robot.RobotCode);
    }

    [Fact]
    public async Task Handler_gives_up_after_three_lost_races_with_a_clear_conflict()
    {
        var repository = new PhysicalRobotRepository([]);
        repository.BeforeInsert = _ => repository.Codes.Add(RobotCodeAllocator.Next(repository.Codes));
        var handler = new RegisterPhysicalRobotCommandHandler(repository, new FixedTimeProvider(Now));

        var conflict = await Assert.ThrowsAsync<ConflictException>(() => handler.Handle(
            new RegisterPhysicalRobotCommand(ActorId, new RegisterPhysicalRobotRequest("Robot")), default));

        Assert.Equal("ROBOT_CODE_CONFLICT", conflict.Code);
        Assert.Equal("Mã robot vừa được cấp cho một robot khác. Bấm Đăng ký robot lại.", conflict.Message);
        Assert.Equal(RegisterPhysicalRobotCommandHandler.MaxAttempts, repository.Attempts.Count);
        Assert.Empty(repository.Inserted);
    }

    [Fact]
    public void Rename_validator_applies_the_registration_name_rules_and_needs_a_version()
    {
        var validator = new RenamePhysicalRobotValidator();
        var valid = new RenamePhysicalRobotCommand(Guid.NewGuid(), ActorId,
            new RenamePhysicalRobotRequest(Guid.NewGuid(), 4, $" {new string('N', 150)} "));

        Assert.True(validator.TestValidate(valid).IsValid);
        Assert.True(validator.TestValidate(valid with { Request = valid.Request with { DisplayName = "  " } })
            .ShouldHaveValidationErrorFor(command => command.Request.DisplayName).Any());
        Assert.True(validator.TestValidate(valid with { Request = valid.Request with { DisplayName = new string('N', 151) } })
            .ShouldHaveValidationErrorFor(command => command.Request.DisplayName).Any());
        Assert.True(validator.TestValidate(valid with { Request = valid.Request with { ExpectedConfigVersion = 0 } })
            .ShouldHaveValidationErrorFor(command => command.Request.ExpectedConfigVersion).Any());
        Assert.True(validator.TestValidate(valid with { Request = valid.Request with { RequestId = Guid.Empty } })
            .ShouldHaveValidationErrorFor(command => command.Request.RequestId).Any());
    }

    /// <summary>Behaves like UQ_Robots_RobotCode: an insert whose code is already listed is refused and writes nothing.</summary>
    private sealed class PhysicalRobotRepository(IEnumerable<string> codes) : IPhysicalRobotRepository
    {
        public List<string> Codes { get; } = [.. codes];
        public List<string> Attempts { get; } = [];
        public List<(Robot Robot, AuditLog Audit)> Inserted { get; } = [];
        public Action<int>? BeforeInsert { get; set; }

        public Task<IReadOnlyList<Robot>> ListPhysicalRobotsAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<Robot>>([]);


        public Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]);

        public Task<IReadOnlyList<UpcomingTourTarget>> ListUpcomingTourTargetsAsync(DateTimeOffset from, DateTimeOffset to,
            CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<UpcomingTourTarget>>([]);

        public Task<Robot?> LockPhysicalRobotAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<Robot>> ListPhysicalRobotsWithNavStateAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<IReadOnlyList<string>> ListRobotCodesAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<string>>([.. Codes]);

        public Task<bool> TryInsertRegisteredRobotAsync(Robot robot, AuditLog auditLog, CancellationToken cancellationToken)
        {
            Attempts.Add(robot.RobotCode);
            BeforeInsert?.Invoke(Attempts.Count);
            if (Codes.Contains(robot.RobotCode, StringComparer.OrdinalIgnoreCase)) return Task.FromResult(false);
            Codes.Add(robot.RobotCode);
            Inserted.Add((robot, auditLog));
            return Task.FromResult(true);
        }
    }

    private sealed class FixedTimeProvider(DateTimeOffset utcNow) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => utcNow;
    }
}
