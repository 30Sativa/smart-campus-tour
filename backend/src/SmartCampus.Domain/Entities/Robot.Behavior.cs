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
}
