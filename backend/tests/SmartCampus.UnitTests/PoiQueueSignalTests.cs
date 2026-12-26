using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Notifications;
using SmartCampus.Application.Common.Behaviors;
using SmartCampus.Application.Features.Accounts.Commands.DeactivateAccount;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiRevision;
using SmartCampus.Application.Features.MapPoi.Commands.DeletePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.ImportPoiFiles;
using SmartCampus.Application.Features.MapPoi.Commands.ReactivatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.RecordPoiVerification;
using SmartCampus.Application.Features.MapPoi.Commands.ResubmitPoiSamePose;
using SmartCampus.Application.Features.MapPoi.Commands.RetirePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.SubmitPoiProposal;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.UnitTests;

public sealed class PoiQueueSignalTests
{
    private readonly CountingNotifier notifier = new();

    private static SubmitPoiProposalCommand Submit() => new(Guid.NewGuid(), Guid.NewGuid(), null!);

    [Fact]
    public async Task APoiProposalChange_TellsTheTechnicalConsolesAfterItSucceeded()
    {
        var behavior = new PoiQueueNotificationBehavior<SubmitPoiProposalCommand, PoiProposalView>(notifier);
        var told = -1;
        await behavior.Handle(Submit(), _ =>
        {
            told = notifier.Count; // Not yet: the handler and the commits inside the pipeline come first.
            return Task.FromResult<PoiProposalView>(null!);
        }, CancellationToken.None);

        Assert.Equal((0, 1), (told, notifier.Count));
    }

    [Fact]
    public async Task AFailedPoiProposalChange_TellsNothing()
    {
        var behavior = new PoiQueueNotificationBehavior<SubmitPoiProposalCommand, PoiProposalView>(notifier);
        await Assert.ThrowsAsync<InvalidOperationException>(() => behavior.Handle(Submit(),
            _ => throw new InvalidOperationException(), CancellationToken.None));
        Assert.Equal(0, notifier.Count);
    }

    [Fact]
    public async Task AnotherCommand_TellsNothing()
    {
        await new PoiQueueNotificationBehavior<DeactivateAccountCommand, Unit>(notifier).Handle(
            new DeactivateAccountCommand(Guid.NewGuid(), Guid.NewGuid()), _ => Task.FromResult(Unit.Value), CancellationToken.None);
        Assert.Equal(0, notifier.Count);
    }

    /// <summary>Every command that changes what the Technical POI lists show; a new one must join this list.</summary>
    [Fact]
    public void EveryCommandChangingThePoiQueue_CarriesTheMarker()
    {
        var marked = typeof(IPoiQueueCommand).Assembly.GetTypes()
            .Where(type => type is { IsClass: true, IsAbstract: false } && typeof(IPoiQueueCommand).IsAssignableFrom(type))
            .Select(type => type.Name).Order(StringComparer.Ordinal).ToArray();

        Assert.Equal(new[]
        {
            nameof(CreatePoiProposalCommand),
            nameof(CreatePoiRevisionCommand),
            nameof(DeletePoiProposalCommand),
            nameof(DiscardPoiProposalCommand),
            nameof(ImportPoiFilesCommand),
            nameof(ReactivatePoiProposalCommand),
            nameof(RecordPoiVerificationCommand),
            nameof(ResubmitPoiSamePoseCommand),
            nameof(RetirePoiProposalCommand),
            nameof(SubmitPoiProposalCommand),
        }, marked);
    }

    private sealed class CountingNotifier : IPoiQueueNotifier
    {
        public int Count { get; private set; }
        public void PoiQueueChanged() => Count++;
    }
}
