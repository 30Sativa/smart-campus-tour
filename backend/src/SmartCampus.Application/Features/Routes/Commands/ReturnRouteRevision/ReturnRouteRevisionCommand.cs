using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record ReturnRouteRevisionRequest(string? Reason);

/// <summary>
/// ADR-0102: Technical Staff return the current submitted revision of a route to Staff with a reason, while it still waits
/// for its test run: not PASS and no robot test run open on it. The revision reads RETURNED from then on.
/// </summary>
public sealed record ReturnRouteRevisionCommand(Guid ActorUserId, Guid RevisionId, ReturnRouteRevisionRequest Request)
    : IRouteMutationCommand<RouteRevisionView>, IRouteQueueCommand;

public sealed class ReturnRouteRevisionCommandValidator : AbstractValidator<ReturnRouteRevisionCommand>
{
    public ReturnRouteRevisionCommandValidator()
    {
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.RevisionId).NotEmpty();
        RuleFor(c => c.Request.Reason)
            .Must(reason => (reason?.Trim().Length ?? 0) >= RouteRevisionReturns.MinReasonLength)
            .WithMessage($"Lý do trả lại cần ít nhất {RouteRevisionReturns.MinReasonLength} ký tự.")
            .Must(reason => (reason?.Trim().Length ?? 0) <= RouteRevisionReturns.MaxReasonLength)
            .WithMessage($"Lý do trả lại tối đa {RouteRevisionReturns.MaxReasonLength} ký tự.");
    }
}

public sealed class ReturnRouteRevisionCommandHandler(
    IRouteRevisionRepository repo,
    IRouteRobotTestRepository robotRuns,
    IApplicationDbContext dbContext,
    Tours.TourScheduleSettings schedule,
    TimeProvider clock)
    : IRequestHandler<ReturnRouteRevisionCommand, RouteRevisionView>
{
    public async Task<RouteRevisionView> Handle(ReturnRouteRevisionCommand command, CancellationToken ct)
    {
        var revision = await repo.FindRevisionAsync(command.RevisionId, ct)
            ?? throw new NotFoundException("Route revision", command.RevisionId);
        // The route row lock serializes this with a save, a submit and another return of the same route.
        var route = await repo.LockRouteAsync(revision.RouteId, ct) ?? throw new NotFoundException("Versioned route", revision.RouteId);
        if ((await repo.ListReturnsAsync(route.Id, ct)).Any(item => item.RouteRevisionId == revision.Id))
            throw new ConflictException("Phiên bản tuyến này đã được trả lại cho Staff.", RouteRevisionReturns.ReturnedCode);
        var current = await repo.GetCurrentRevisionAsync(route.Id, ct);
        if (current?.Id != revision.Id)
            throw new ConflictException("Chỉ trả lại được phiên bản mới nhất của tuyến. Tải lại danh sách tuyến.", RouteRevisionReturns.NotCurrentCode);
        if (await repo.GetSubmissionsAsync(revision.Id, ct) is not { Count: > 0 })
            throw new ConflictException("Phiên bản tuyến chưa được gửi chạy thử nên không cần trả lại.", RouteRobotTestPreconditions.NotSubmittedCode);

        var stops = await repo.GetStopsAsync(revision.Id, ct);
        var pois = await RoutePoiStatus.EvaluateAsync(repo, stops, ct);
        var path = RouteNavigationConfigurationFactory.FromRevision(revision, stops);
        var applied = RouteVerification.WithPoiChanges(RouteVerification.Evaluate(revision, stops,
            RouteVerification.RunsOnPath(await repo.GetTestRunsForRouteAsync(route.Id, ct), path)), pois.AnyMoved);
        if (applied.Status == RouteLegCoverage.Pass)
            throw new ConflictException(
                "Tuyến đã chạy thử đạt nên không trả lại được. Muốn bỏ tuyến thì Staff ngừng sử dụng hoặc xóa tuyến.",
                RouteRobotTestPreconditions.AlreadyPassedCode);
        if ((await robotRuns.ListRunsForRevisionAsync(revision.Id, ct)).Any(run => RouteRobotTestRunStatuses.IsOpen(run.Status)))
            throw new ConflictException("Robot đang chạy thử phiên bản này. Chờ lần chạy kết thúc hoặc hủy nó rồi mới trả lại.",
                RouteRevisionReturns.RunOpenCode);

        var now = clock.GetUtcNow();
        var reason = command.Request.Reason!.Trim();
        repo.Add(new RouteRevisionReturn
        {
            Id = Guid.NewGuid(),
            RouteRevisionId = revision.Id,
            ReturnedByUserId = command.ActorUserId,
            ReturnedAt = now,
            ReturnReason = reason
        });
        repo.AddAudit(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = RouteRevisionReturns.ReturnedAudit,
            EntityType = "RouteRevision",
            EntityId = revision.Id.ToString("D"),
            ResultCode = RouteRevisionReturns.Returned,
            OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { RouteId = route.Id, revision.Name, revision.RevisionNumber, Reason = reason })
        });
        // The view reads the return back from the database.
        await dbContext.SaveChangesAsync(ct);
        return await RouteRevisionMapper.Load(repo, route.Id, revision.Id, true, ct, schedule);
    }
}
