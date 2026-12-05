namespace SmartCampus.Application.Features.FleetCamera;

public static class CameraDemandReasons
{
    /// <summary>A Tour assigned to this robot is RUNNING: students and the Operator watch it.</summary>
    public const string TourRunning = "TOUR_RUNNING";

    /// <summary>A Staff page (start check) holds a lease on this robot's camera.</summary>
    public const string StaffWatching = "STAFF_WATCHING";

    /// <summary>Nobody needs the camera: the robot stops capturing.</summary>
    public const string Idle = "IDLE";
}

/// <summary>
/// Answer to the robot's poll: capture and publish while <see cref="Wanted"/>. <see cref="HeadsetCommand"/> (ADR-0056
/// addendum) is a Staff wake/sleep press for the headset, handed out once, or null. <see cref="Tour"/> tells the MC
/// character in the headset where the running Tour is and what to say there; null when no Tour runs on the robot.
/// <see cref="ServerTime"/> is the server clock when it answered, so quest-stream can place
/// <see cref="QuestTourStop.NarrationStartsAt"/> on its own clock.
/// </summary>
public sealed record CameraDemand(bool Wanted, string Reason, int PollSeconds, HeadsetCommandOrder? HeadsetCommand = null,
    QuestTourStop? Tour = null, DateTimeOffset? ServerTime = null);

/// <summary>
/// The running Tour as the headset MC needs it. quest-stream turns it into the "arrived" and "departed" events the
/// headset app listens to: a new <see cref="VisitId"/> with <see cref="Step"/> OBSERVING and not <see cref="IsHeld"/>
/// is an arrival at <see cref="StopId"/>; NAVIGATING towards <see cref="StopId"/> is a departure.
/// <see cref="NarrationText"/> is the text the Student page reads for that stop. <see cref="NarrationStartsAt"/> is the
/// server time at which the Student page starts reading it (arrival plus the narration lead-in), so the MC's subtitles
/// start at the same moment; <see cref="NarrationAudioUrl"/> is the API path of the same spoken file (ADR-0081), whose
/// length times the subtitles. Both are null when unknown.
/// </summary>
public sealed record QuestTourStop(
    Guid TourId,
    string? Step,
    bool IsHeld,
    Guid? VisitId,
    Guid? StopId,
    int? StopOrder,
    string? StopName,
    string? NarrationText,
    DateTimeOffset? NarrationStartsAt = null,
    string? NarrationAudioUrl = null);

/// <summary>
/// What a Staff page learns when it renews its lease. <see cref="Stream"/> is the relay URL and token (ADR-0055), null
/// when the relay is not configured or carries another robot.
/// </summary>
public sealed record RobotCameraStatus(
    string RobotCode,
    bool Wanted,
    string Reason,
    bool RobotListening,
    DateTimeOffset? LastPollAt,
    DateTimeOffset? LeaseUntil,
    StreamRelay.StreamAccess? Stream = null);

public static class CameraDemandRules
{
    /// <summary>A running Tour always wins; otherwise a lease that has not ended yet.</summary>
    public static (bool Wanted, string Reason) Decide(bool hasRunningTour, DateTimeOffset? leaseUntil, DateTimeOffset now) =>
        hasRunningTour ? (true, CameraDemandReasons.TourRunning)
        : leaseUntil is { } until && until > now ? (true, CameraDemandReasons.StaffWatching)
        : (false, CameraDemandReasons.Idle);
}
