using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk;

internal static class TourTalkReadHelpers
{
    public static bool IsVisibleToViewer(TourTalkEntry entry, Guid rosterRowId) =>
        entry.From == TourTalkSenders.Staff || entry.RosterRowId == rosterRowId;

    public static TourTalkAudio RequireAudio(TourTalkEntry? entry)
    {
        var (content, type) = (entry?.Audio, entry?.AudioType);
        return content is null || type is null
            ? throw new NotFoundException("Đoạn ghi âm không còn được lưu.")
            : new TourTalkAudio(content, type);
    }
}
