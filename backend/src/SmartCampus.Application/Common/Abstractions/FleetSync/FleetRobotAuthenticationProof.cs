namespace SmartCampus.Application.Common.Abstractions.FleetSync;

// Authentication-only proof: never put the hash in claims, public DTOs, telemetry snapshots or hub projections.
public sealed record FleetRobotAuthenticationProof(
    FleetRobotIdentity Identity,
    byte[] VerifiedCredentialHash,
    bool IsConnectionConfirmedForCredential = false);
