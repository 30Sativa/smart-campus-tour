namespace SmartCampus.Application.Features.FleetCamera.Models;

/// <summary>
/// Answer to the robot's poll: capture and publish while <see cref="Wanted"/>. <see cref="HeadsetCommand"/> (ADR-0056
/// addendum) is a Staff wake/sleep press for the headset, handed out once, or null. <see cref="Tour"/> tells the MC
/// character in the headset where the running Tour is and what to say there; null when no Tour runs on the robot.
/// <see cref="ServerTime"/> is the server clock when it answered, so quest-stream can place
/// <see cref="QuestTourStop.NarrationStartsAt"/> on its own clock.
/// </summary>
public sealed record CameraDemand(bool Wanted, string Reason, int PollSeconds, HeadsetCommandOrder? HeadsetCommand = null,
    QuestTourStop? Tour = null, DateTimeOffset? ServerTime = null);
