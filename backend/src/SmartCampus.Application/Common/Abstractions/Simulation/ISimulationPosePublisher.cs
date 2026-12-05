namespace SmartCampus.Application.Common.Abstractions.Simulation;

public sealed record SimulationPose(
    string RobotId, string Source, string WorldId, string FrameId,
    Guid StreamId, long Seq, DateTimeOffset CapturedAt,
    double X, double Y, double Z, double Yaw);

public interface ISimulationPosePublisher
{
    Task PublishAsync(SimulationPose pose, CancellationToken cancellationToken);
}
