using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests.Support;

/// <summary>The robot command queue over a list, with the filters of <c>EfRobotCommandRepository</c>.</summary>
internal sealed class InMemoryRobotCommands(params RobotCommand[] commands) : IRobotCommandRepository
{
    public List<RobotCommand> Commands { get; } = [.. commands];
    public (Guid RobotId, Guid? MapVersionId, byte[]? Sha256, DateTimeOffset At)? LastLoadSuccess { get; private set; }
    public (Guid RobotId, string Reason, DateTimeOffset At)? LastLoadFailure { get; private set; }

    public Task<RobotCommand?> FindAsync(Guid id, CancellationToken ct) => One(c => c.Id == id);
    public Task<RobotCommand?> LockAsync(Guid id, CancellationToken ct) => FindAsync(id, ct);
    public void Add(RobotCommand command) => Commands.Add(command);

    public Task<IReadOnlyList<RobotCommand>> ListOpenAsync(CancellationToken ct) => Many(c => c.IsOpen);
    public Task<IReadOnlyList<RobotCommand>> ListOpenPrimaryAsync(CancellationToken ct) => Many(OpenPrimary);
    public Task<bool> HasOpenAsync(Guid robotId, CancellationToken ct) => Any(c => c.RobotId == robotId && c.IsOpen);
    public Task<bool> HasOpenPrimaryAsync(Guid robotId, CancellationToken ct) => Any(c => c.RobotId == robotId && OpenPrimary(c));
    public Task<IReadOnlyList<RobotCommand>> LockOpenPrimaryAsync(Guid robotId, CancellationToken ct) => Many(c => c.RobotId == robotId && OpenPrimary(c));

    public Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken ct) =>
        One(c => c.RobotId == robotId && c.Kind == RobotCommandKinds.LoadMap && c.IsOpen);
    public Task<RobotCommand?> LockOpenLoadMapAsync(Guid robotId, CancellationToken ct) => FindOpenLoadMapAsync(robotId, ct);
    public Task RecordMapLoadSuccessAsync(Guid robotId, Guid? mapVersionId, byte[]? packageSha256, DateTimeOffset now, CancellationToken ct)
    {
        LastLoadSuccess = (robotId, mapVersionId, packageSha256, now);
        return Task.CompletedTask;
    }
    public Task RecordMapLoadFailureAsync(Guid robotId, string reasonCode, DateTimeOffset now, CancellationToken ct)
    {
        LastLoadFailure = (robotId, reasonCode, now);
        return Task.CompletedTask;
    }

    public Task<RobotCommand?> FindOpenNavAsync(Guid robotId, CancellationToken ct) =>
        One(c => c.RobotId == robotId && c.Purpose == RobotCommandPurposes.Nav && c.IsOpen);
    public Task<RobotCommand?> LockOpenNavAsync(Guid robotId, CancellationToken ct) => FindOpenNavAsync(robotId, ct);

    public Task<bool> HasOpenMappingAsync(Guid robotId, CancellationToken ct) =>
        Any(c => c.RobotId == robotId && c.IsOpen && RobotCommandKinds.IsMapping(c.Kind));
    public Task<IReadOnlyList<RobotCommand>> ListForMappingSessionAsync(Guid sessionId, CancellationToken ct) => Many(c => c.MappingSessionId == sessionId);

    public Task<RobotCommand?> FindOpenGoToAsync(Guid robotId, string purpose, CancellationToken ct) =>
        One(c => c.RobotId == robotId && c.Purpose == purpose && c.Kind == RobotCommandKinds.GoTo && c.IsOpen);
    public Task<RobotCommand?> LockOpenGoToAsync(Guid robotId, string purpose, CancellationToken ct) => FindOpenGoToAsync(robotId, purpose, ct);
    public Task<RobotCommand?> FindOpenCancelAsync(Guid robotId, string purpose, CancellationToken ct) =>
        Task.FromResult(Commands.OrderBy(c => c.IssuedAt).FirstOrDefault(c => c.RobotId == robotId && c.Purpose == purpose &&
            c.Kind == RobotCommandKinds.Cancel && c.IsOpen));
    public Task<RobotCommand?> LockOpenCancelAsync(Guid robotId, string purpose, CancellationToken ct) => FindOpenCancelAsync(robotId, purpose, ct);
    public Task<RobotCommand?> LockOpenCancelOfAsync(Guid goToId, CancellationToken ct) => One(c => c.TargetCommandId == goToId && c.IsOpen);
    public Task<bool> HasOpenCancelOfAsync(Guid goToId, CancellationToken ct) => Any(c => c.TargetCommandId == goToId && c.IsOpen);

    public Task<Guid?> FindOpenTourIdAsync(Guid robotId, CancellationToken ct) =>
        Task.FromResult(Commands.FirstOrDefault(c => c.RobotId == robotId && c.IsOpen && c.TourId is not null)?.TourId);
    public Task<RobotCommand?> LockOpenTourGoToAsync(Guid tourId, CancellationToken ct) =>
        One(c => c.TourId == tourId && c.Kind == RobotCommandKinds.GoTo && c.IsOpen);
    public Task<RobotCommand?> FindLegGoToAsync(Guid legId, CancellationToken ct) => One(c => c.LegId == legId && c.Kind == RobotCommandKinds.GoTo);

    private static bool OpenPrimary(RobotCommand command) => command.IsOpen && command.Kind != RobotCommandKinds.Cancel;
    private Task<RobotCommand?> One(Func<RobotCommand, bool> match) => Task.FromResult(Commands.SingleOrDefault(match));
    private Task<bool> Any(Func<RobotCommand, bool> match) => Task.FromResult(Commands.Any(match));
    private Task<IReadOnlyList<RobotCommand>> Many(Func<RobotCommand, bool> match) =>
        Task.FromResult<IReadOnlyList<RobotCommand>>(Commands.Where(match).ToArray());
}
