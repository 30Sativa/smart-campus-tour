namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public interface IFleetRobotAuthenticator
{
    Task<FleetRobotAuthenticationProof?> AuthenticateAsync(
        string robotCode,
        string credential,
        CancellationToken cancellationToken);
}
