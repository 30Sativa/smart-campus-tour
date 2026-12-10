using System.Text;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourTalk;

/// <summary>
/// One message as a reader sees it. Staff readers see the sender row (<see cref="ViewerName"/>, <see cref="ViewerClass"/>,
/// <see cref="ViewerRowType"/>); a Viewer only ever reads the Staff messages and its own, without any row data.
/// <see cref="AudioAvailable"/> is false once the clip was dropped to keep memory bounded.
/// </summary>
public sealed record TourTalkMessageView(Guid Id, long Seq, string From, string? Text, bool HasAudio, bool AudioAvailable,
    int? AudioDurationMs, string? StaffName, string? ViewerName, string? ViewerClass, string? ViewerRowType, bool Mine,
    DateTimeOffset SentAt);
