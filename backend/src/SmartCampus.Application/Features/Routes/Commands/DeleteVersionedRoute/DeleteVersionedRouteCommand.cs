using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record DeleteVersionedRouteResult(Guid RouteId, string Name, int DeletedRevisions, int DeletedTestRuns, int DeletedRobotTestRuns);

/// <summary>
/// ADR-0102: deletes a versioned route for good while no Tour, in any state, uses it or one of its revisions; a route that
/// passed its test run is deleted the same way. Its revisions, stops, submissions, returns, manual test records, robot test
/// runs with their legs and leg evidence go with it. Otherwise 409 ROUTE_HAS_TOURS: the route can only be retired.
/// </summary>
public sealed record DeleteVersionedRouteCommand(Guid ActorUserId, Guid RouteId)
    : IRouteMutationCommand<DeleteVersionedRouteResult>, IRouteQueueCommand;

public sealed class DeleteVersionedRouteCommandValidator : AbstractValidator<DeleteVersionedRouteCommand>
{
    public DeleteVersionedRouteCommandValidator()
    {
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.RouteId).NotEmpty();
    }
}

public sealed class DeleteVersionedRouteCommandHandler(IRouteRevisionRepository repo, TimeProvider clock)
    : IRequestHandler<DeleteVersionedRouteCommand, DeleteVersionedRouteResult>
{
    public async Task<DeleteVersionedRouteResult> Handle(DeleteVersionedRouteCommand command, CancellationToken ct)
    {
        // The route row lock serializes this with a save, a submit, a return and a Tour create naming the route.
        var route = await repo.LockRouteAsync(command.RouteId, ct) ?? throw new NotFoundException("Versioned route", command.RouteId);
        var tours = await repo.ListRouteTourNamesAsync(route.Id, ct);
        if (tours.Count > 0) throw RouteDeletion.HasTours(tours);

        var name = (await repo.GetCurrentRevisionAsync(route.Id, ct))?.Name ?? route.Name;
        var counts = await repo.CountRouteDeletionAsync(route.Id, ct);
        await repo.DeleteRouteAsync(route.Id, ct);
        repo.AddAudit(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = RouteDeletion.DeletedAudit,
            EntityType = "Route",
            EntityId = route.Id.ToString("D"),
            ResultCode = "DELETED",
            OccurredAt = clock.GetUtcNow(),
            DataJson = JsonSerializer.Serialize(new
            {
                Name = name, RevisionCount = counts.Revisions, TestRunCount = counts.TestRuns, RobotTestRunCount = counts.RobotTestRuns
            })
        });
        return new(route.Id, name, counts.Revisions, counts.TestRuns, counts.RobotTestRuns);
    }
}
