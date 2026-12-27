namespace SmartCampus.Application.Common.Abstractions.Notifications;

/// <summary>Told after a ballot change has committed.</summary>
public interface ITourBallotNotifier
{
    void BallotChanged(TourBallotSignal signal);
}
