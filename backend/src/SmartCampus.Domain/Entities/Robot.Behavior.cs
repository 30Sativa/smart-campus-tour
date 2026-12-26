namespace SmartCampus.Domain.Entities;

public partial class Robot
{
    /// <summary>IsDispatchEnabled is not this: registration leaves it false and nothing sets it true.</summary>
    public bool IsDeactivated => DeactivatedAt is not null;

    public bool IsPhysical => SourceType == "PHYSICAL";

    public bool HasActiveCredential => CredentialHash is not null;

    public string CredentialStatus =>
        CredentialHash is not null ? "ACTIVE"
        : CredentialRevokedAt is not null ? "REVOKED"
        : "NOT_ISSUED";

    public bool IsHeldForTour => CurrentTourId is not null;

    /// <summary>The robot answered a StartNav/StopNav: Nav2 is up or down as asked, and the last navigation error is over.</summary>
    public void NavChanged(bool active, DateTimeOffset at)
    {
        NavActive = active;
        NavChangedAt = at;
        LastNavErrorCode = null;
        LastNavErrorMessage = null;
        LastNavErrorAt = null;
    }

    /// <summary>A StartNav/StopNav failed or got no answer. <paramref name="active"/> is Nav2's state when the robot reported it.</summary>
    public void NavFailed(string code, string? message, DateTimeOffset at, bool? active = null)
    {
        if (active is { } known)
        {
            NavActive = known;
            NavChangedAt = at;
        }
        LastNavErrorCode = code;
        LastNavErrorMessage = message;
        LastNavErrorAt = at;
    }
}
