namespace SmartCampus.Application.Common.Abstractions.FleetSync;

// Authentication-only proof: never put the hash in claims, public DTOs, telemetry snapshots or hub projections.
public sealed record FleetRobotAuthenticationProof(
    FleetRobotIdentity Identity,
    byte[] VerifiedCredentialHash,
    bool IsConnectionConfirmedForCredential = false,
    // ADR-0092: FirstAcceptedSyncAt is set, by a first accepted report or by a command poll; the former also needs the map.
    bool HasConfirmedConnection = false);
