namespace SmartCampus.Application.Features.Tours.Voting;

public enum NextStopOutcome
{
    /// <summary><see cref="NextStopChoice.WinnerStopId"/> is the next POI.</summary>
    Chosen,
    /// <summary>POIs remain but every one is locked: the robot waits (ADR-0065 rule 8).</summary>
    AllRemainingLocked,
    /// <summary>Every POI was visited or skipped: the next target is the end.</summary>
    End
}
