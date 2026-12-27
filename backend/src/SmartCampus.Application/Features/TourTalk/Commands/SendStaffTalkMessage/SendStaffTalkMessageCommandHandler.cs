using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Commands.SendStaffTalkMessage;

public sealed class SendStaffTalkMessageCommandHandler(ITourTalkReader reader, ITourTalkStore store, TimeProvider clock)
    : IRequestHandler<SendStaffTalkMessageCommand, TourTalkMessageView>
{
    public async Task<TourTalkMessageView> Handle(SendStaffTalkMessageCommand command, CancellationToken ct)
    {
        var tour = await reader.GetTourAsync(command.TourId, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        if (tour.OperatorUserId != command.Actor)
            throw new ForbiddenException("Chỉ người vận hành được giao cho Tour mới nói chuyện với người xem được.");
        TourTalkWindow.EnsureOpen(tour.State, tour.ScheduledStartAt, clock.GetUtcNow());

        var text = TourTalkLimits.NormalizeText(command.Text);
        var audio = command.Audio is { Length: > 0 } ? command.Audio : null;
        var entry = store.AddStaff(tour.TourId, command.Actor, tour.OperatorName, text.Length > 0 ? text : null, audio,
            audio is null ? null : TourTalkLimits.NormalizeAudioType(command.AudioContentType),
            audio is null ? null : command.AudioDurationMs);
        return entry.ForStaff();
    }
}
