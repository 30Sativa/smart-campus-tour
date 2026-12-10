namespace SmartCampus.Application.Features.Tours;

/// <summary>The default when no realtime channel is hosted (tests, tools): nothing is told, screens keep polling.</summary>
public sealed class NoTourBallotNotifier : ITourBallotNotifier
{
    public void BallotChanged(TourBallotSignal signal) { }
}
