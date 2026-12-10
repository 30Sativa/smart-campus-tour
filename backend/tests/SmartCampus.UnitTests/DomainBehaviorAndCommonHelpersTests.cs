using FluentValidation;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class DomainBehaviorAndCommonHelpersTests
{
    [Fact]
    public void RowVersionToken_RoundTripsValid8ByteToken_AndRejectsInvalidInput()
    {
        var raw = new byte[] { 0, 0, 0, 0, 0, 0, 0, 42 };
        var encoded = RowVersionToken.Encode(raw);

        Assert.True(RowVersionToken.IsValid(encoded));
        Assert.Equal(raw, RowVersionToken.Decode(encoded, requireCanonicalBase64: true));
        Assert.Null(RowVersionToken.DecodeOptional(null));

        Assert.False(RowVersionToken.IsValid("not-base64!"));
        Assert.False(RowVersionToken.IsValid(Convert.ToBase64String(new byte[] { 1, 2, 3 })));
        Assert.Throws<ValidationException>(() => RowVersionToken.Decode("invalid"));
    }

    [Fact]
    public void RequestPayloadHash_IsDeterministicForEqualPayloads()
    {
        var a = RequestPayloadHash.ComputeHex(new { Action = "TEST", Value = 123 });
        var b = RequestPayloadHash.ComputeHex(new { Action = "TEST", Value = 123 });
        var c = RequestPayloadHash.ComputeHex(new { Action = "TEST", Value = 124 });

        Assert.Equal(64, a.Length);
        Assert.Equal(a, b);
        Assert.NotEqual(a, c);
    }

    [Fact]
    public void PoiProposalBehavior_EnforcesLifecyclePredicates()
    {
        var active = new PoiProposal();
        Assert.True(active.IsWritable);
        Assert.True(active.CanDiscard(usedInRoute: false));
        Assert.False(active.CanDiscard(usedInRoute: true));
        Assert.True(active.CanRetire(hasPass: true, usedInRoute: true));
        Assert.False(active.CanRetire(hasPass: true, usedInRoute: false));
        Assert.False(active.CanReactivate);

        var retired = new PoiProposal { RetiredAt = DateTimeOffset.UtcNow };
        Assert.True(retired.IsRetired);
        Assert.False(retired.IsWritable);
        Assert.True(retired.CanReactivate);

        var discarded = new PoiProposal { DiscardedAt = DateTimeOffset.UtcNow };
        Assert.True(discarded.IsDiscarded);
        Assert.False(discarded.IsWritable);
        Assert.False(discarded.CanReactivate);
    }

    [Fact]
    public void RobotBehavior_ReportsCredentialLifecycleStatus()
    {
        Assert.Equal("NOT_ISSUED", new Robot().CredentialStatus);
        Assert.Equal("ACTIVE", new Robot { CredentialHash = [1, 2, 3] }.CredentialStatus);
        Assert.Equal("REVOKED", new Robot { CredentialRevokedAt = DateTimeOffset.UtcNow }.CredentialStatus);
    }

    [Fact]
    public void RobotConnectionStatusEvaluator_MatchesFreshnessRules()
    {
        var now = DateTimeOffset.Parse("2026-12-05T00:00:00Z");
        var settings = new FleetSyncSettings(
            TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(30),
            TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(1));

        var unconfirmed = new Robot { RobotCode = "r1", FirstAcceptedSyncAt = null };
        Assert.Equal(RobotConnectionStatusEvaluator.Unconfirmed,
            RobotConnectionStatusEvaluator.Evaluate(unconfirmed, null, now, settings));

        var confirmed = new Robot { RobotCode = "r1", FirstAcceptedSyncAt = now.AddMinutes(-10) };
        Assert.Equal(RobotConnectionStatusEvaluator.AwaitingData,
            RobotConnectionStatusEvaluator.Evaluate(confirmed, null, now, settings));

        var identity = new FleetRobotIdentity("r1", "PHYSICAL", "Robot 1", false);
        var report = new FleetTelemetryReport("r1", Guid.NewGuid(), 1, now, "map-v1", "map", null, "IDLE", null, true, true, null, 90);
        var fresh = new FleetTelemetrySnapshot(identity, report, now.AddSeconds(-10));
        var stale = new FleetTelemetrySnapshot(identity, report, now.AddSeconds(-45));

        Assert.Equal(RobotConnectionStatusEvaluator.Connected,
            RobotConnectionStatusEvaluator.Evaluate(confirmed, fresh, now, settings));
        Assert.Equal(RobotConnectionStatusEvaluator.Disconnected,
            RobotConnectionStatusEvaluator.Evaluate(confirmed, stale, now, settings));
    }

    [Fact]
    public void MapVersionBehavior_ChecksExactDeploymentShaAndPassFlags()
    {
        var mapId = Guid.NewGuid();
        var sha = new byte[32];
        sha[0] = 7;
        var map = new MapVersion { Id = mapId, PackageSha256 = sha, ValidationStatus = "VALID" };

        var passing = new MapDeploymentCheck
        {
            MapVersionId = mapId,
            PackageSha256 = (byte[])sha.Clone(),
            LocalizationPassed = true,
            DisplayPassed = true
        };
        var failing = new MapDeploymentCheck
        {
            MapVersionId = mapId,
            PackageSha256 = (byte[])sha.Clone(),
            LocalizationPassed = false,
            DisplayPassed = true
        };

        Assert.True(map.IsValid);
        Assert.False(map.IsRetired);
        Assert.True(map.IsCurrentlyDeployedOn(passing));
        Assert.False(map.IsCurrentlyDeployedOn(failing));
        Assert.False(map.IsCurrentlyDeployedOn(null));
    }
}
