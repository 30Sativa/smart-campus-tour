namespace SmartCampus.Application.Features.Tours;

/// <summary>Told after a ballot change has committed.</summary>
public interface ITourBallotNotifier
{
    void BallotChanged(TourBallotSignal signal);
}
