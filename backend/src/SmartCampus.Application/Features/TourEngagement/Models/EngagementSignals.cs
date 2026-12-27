namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>What the report can say about a stop, translated by the web.</summary>
public static class EngagementSignals
{
    /// <summary>The stop with the most questions (at least two).</summary>
    public const string MostQuestions = "MOST_QUESTIONS";
    /// <summary>The stop where most viewers left (at least two, and at least a fifth of those who joined).</summary>
    public const string MostLeft = "MOST_LEFT";
    /// <summary>The stop viewers voted for most (at least two votes).</summary>
    public const string MostVoted = "MOST_VOTED";
    /// <summary>The robot stayed at least half again its planned dwell and a minute longer.</summary>
    public const string OverDwell = "OVER_DWELL";
    /// <summary>The robot left before half of its planned dwell.</summary>
    public const string ShortDwell = "SHORT_DWELL";
    /// <summary>The Operator skipped the stop (in the overview: in at least half of its Tours).</summary>
    public const string Skipped = "SKIPPED";
    /// <summary>Visited at least twice in the period and never asked about.</summary>
    public const string NoQuestions = "NO_QUESTIONS";
}
