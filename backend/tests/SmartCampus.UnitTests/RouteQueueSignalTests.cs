using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Notifications;
using SmartCampus.Application.Common.Behaviors;
using SmartCampus.Application.Features.Accounts.Commands.DeactivateAccount;
using SmartCampus.Application.Features.MapPoi.Commands.SubmitPoiProposal;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.Routes.Commands.DeleteVersionedRoute;
using SmartCampus.Application.Features.Routes.Commands.RecordRouteTestRun;
using SmartCampus.Application.Features.Routes.Commands.ReturnRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.SetVersionedRouteAvailability;
using SmartCampus.Application.Features.Routes.Commands.SubmitRouteRevision;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.UnitTests;

public sealed class RouteQueueSignalTests
{
    private readonly CountingNotifier notifier = new();

    private static SubmitRouteRevisionCommand Submit() => new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), null!);

    [Fact]
    public async Task ARouteChange_TellsTheTechnicalConsolesAfterItSucceeded()
    {
        var behavior = new RouteQueueNotificationBehavior<SubmitRouteRevisionCommand, RouteRevisionView>(notifier);
        var told = -1;
        await behavior.Handle(Submit(), _ =>
        {
            told = notifier.Count; // Not yet: the handler and the commits inside the pipeline come first.
            return Task.FromResult<RouteRevisionView>(null!);
        }, CancellationToken.None);

        Assert.Equal((0, 1), (told, notifier.Count));
    }

    [Fact]
    public async Task AFailedRouteChange_TellsNothing()
    {
        var behavior = new RouteQueueNotificationBehavior<SubmitRouteRevisionCommand, RouteRevisionView>(notifier);
        await Assert.ThrowsAsync<InvalidOperationException>(() => behavior.Handle(Submit(),
            _ => throw new InvalidOperationException(), CancellationToken.None));
        Assert.Equal(0, notifier.Count);
    }

    [Fact]
    public async Task APoiOrOtherCommand_TellsNoRouteChange()
    {
        await new RouteQueueNotificationBehavior<DeactivateAccountCommand, Unit>(notifier).Handle(
            new DeactivateAccountCommand(Guid.NewGuid(), Guid.NewGuid()), _ => Task.FromResult(Unit.Value), CancellationToken.None);
        await new RouteQueueNotificationBehavior<SubmitPoiProposalCommand, PoiProposalView>(notifier).Handle(
            new SubmitPoiProposalCommand(Guid.NewGuid(), Guid.NewGuid(), null!), _ => Task.FromResult<PoiProposalView>(null!), CancellationToken.None);
        Assert.Equal(0, notifier.Count);
    }

    /// <summary>Every command that changes what the Technical route pages and bell show; a new one must join this list.</summary>
    [Fact]
    public void EveryCommandChangingTheRouteQueue_CarriesTheMarker()
    {
        var marked = typeof(IRouteQueueCommand).Assembly.GetTypes()
            .Where(type => type is { IsClass: true, IsAbstract: false } && typeof(IRouteQueueCommand).IsAssignableFrom(type))
            .Select(type => type.Name).Order(StringComparer.Ordinal).ToArray();

        Assert.Equal(new[]
        {
            nameof(DeleteVersionedRouteCommand),
            nameof(RecordRouteTestRunCommand),
            nameof(ReturnRouteRevisionCommand),
            nameof(SaveRouteRevisionCommand),
            nameof(SetVersionedRouteAvailabilityCommand),
            nameof(SubmitRouteRevisionCommand),
        }, marked);
    }

    private sealed class CountingNotifier : IRouteQueueNotifier
    {
        public int Count { get; private set; }
        public void RouteQueueChanged() => Count++;
    }
}
