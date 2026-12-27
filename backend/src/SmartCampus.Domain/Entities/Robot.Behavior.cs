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

    /// <summary>
    /// Assigns <paramref name="map"/>, or no map. The saved pose belongs to the old map (ADR-0100), and the robot is not yet
    /// ready on the new one, so dispatch stops (ADR-0066). The configuration version rises, so a dialog opened on the old
    /// assignment goes stale (ADR-0104): read the robot behind its lock and keep the lock until the commit.
    /// </summary>
    public void ChangeMap(MapVersion? map, Guid actorUserId, DateTimeOffset at)
    {
        AssignedMapVersionId = map?.Id;
        AssignedAreaKey = map?.AreaKey;
        MapAssignedAt = map is null ? null : at;
        MapAssignedByUserId = map is null ? null : actorUserId;
        LastSavedPoseJson = null;
        LastSavedPoseAt = null;
        IsDispatchEnabled = false;
        ConfigVersion++;
    }

    /// <summary>Nav2 goes down because the robot unloads its map or starts scanning. False when it was not up.</summary>
    public bool StopNav(DateTimeOffset at)
    {
        if (!NavActive) return false;
        NavActive = false;
        NavChangedAt = at;
        return true;
    }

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
