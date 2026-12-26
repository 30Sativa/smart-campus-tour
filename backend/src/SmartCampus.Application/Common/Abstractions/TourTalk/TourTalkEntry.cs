using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Common.Abstractions.TourTalk;

/// <summary>A kept message. <see cref="Audio"/> is cleared when the clip is dropped; <see cref="HasAudio"/> stays.</summary>
public sealed record TourTalkEntry(
    Guid Id,
    long Seq,
    string From,
    string? Text,
    bool HasAudio,
    int? AudioDurationMs,
    Guid? StaffUserId,
    string? StaffName,
    Guid? RosterRowId,
    string? ViewerName,
    string? ViewerClass,
    string? ViewerRowType,
    DateTimeOffset SentAt)
{
    public byte[]? Audio { get; set; }
    public string? AudioType { get; set; }

    public TourTalkMessageView ForStaff() => new(Id, Seq, From, Text, HasAudio, Audio is not null, AudioDurationMs, StaffName,
        ViewerName, ViewerClass, ViewerRowType, false, SentAt);

    /// <summary>A Viewer sees the Staff messages and its own, never another row's identity.</summary>
    public TourTalkMessageView ForViewer(Guid rosterRowId) => new(Id, Seq, From, Text, HasAudio, Audio is not null, AudioDurationMs,
        StaffName, null, null, null, RosterRowId == rosterRowId, SentAt);
}
