using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Commands.SendViewerTalkMessage;

public sealed class SendViewerTalkMessageCommandHandler(ITourTalkReader reader, IInvitationCodeService codes,
    InvitationSettings settings, ITourTalkStore store, TimeProvider clock)
    : IRequestHandler<SendViewerTalkMessageCommand, TourTalkMessageView>
{
    public async Task<TourTalkMessageView> Handle(SendViewerTalkMessageCommand command, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var viewer = await TourTalkViewerAccess.ResolveAsync(reader, codes, settings, command.TourId, command.SessionToken, now, ct);
        TourTalkWindow.EnsureOpen(viewer.TourState, viewer.ScheduledStartAt, now);
        var entry = store.AddViewer(command.TourId, viewer.RosterRowId, viewer.DisplayName, viewer.ClassName, viewer.RowType,
            TourTalkLimits.NormalizeText(command.Text));
        return entry.ForViewer(viewer.RosterRowId);
    }
}
