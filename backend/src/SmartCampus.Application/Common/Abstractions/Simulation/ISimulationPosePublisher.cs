namespace SmartCampus.Application.Common.Abstractions.Simulation;

public interface ISimulationPosePublisher
{
    Task PublishAsync(SimulationPose pose, CancellationToken cancellationToken);
}
