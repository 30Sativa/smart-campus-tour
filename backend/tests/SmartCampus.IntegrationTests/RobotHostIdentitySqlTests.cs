using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Api.Controllers.Contracts;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;
using SmartCampus.Application.Features.RobotDiagnostics.Commands.IngestRobotDiagnostics;

namespace SmartCampus.IntegrationTests;

/// <summary>End-to-end contract and SQL verification for v1.30 robot host identity tracking and move detection.</summary>
public sealed partial class RobotIntegritySqlTests
{
    [Fact]
    public void FleetSyncRequest_JsonDeserialization_SupportsOptionalHostFieldsAndBackwardCompatibility()
    {
        var jsonOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web);

        var legacyJson = """
            {
              "robotId": "amr_01",
              "streamId": "11111111-1111-1111-1111-111111111111",
              "seq": 1,
              "reportedAt": "2026-12-09T08:00:00Z",
              "mapKey": "campus-v1",
              "frameId": "map",
              "status": "IDLE"
            }
            """;
        var legacy = JsonSerializer.Deserialize<FleetSyncRequest>(legacyJson, jsonOpts)!.ToReport();
        Assert.Null(legacy.HostId);
        Assert.Null(legacy.Hostname);

        var withHostJson = """
            {
              "robotId": "amr_01",
              "streamId": "11111111-1111-1111-1111-111111111111",
              "seq": 1,
              "reportedAt": "2026-12-09T08:00:00Z",
              "mapKey": "campus-v1",
              "frameId": "map",
              "status": "IDLE",
              "hostId": "DEADbeef12345678",
              "hostname": "amr-minipc-01"
            }
            """;
        var withHost = JsonSerializer.Deserialize<FleetSyncRequest>(withHostJson, jsonOpts)!.ToReport();
        Assert.Equal("DEADbeef12345678", withHost.HostId);
        Assert.Equal("amr-minipc-01", withHost.Hostname);
    }

    [Fact]
    public void FleetSyncRequest_CarriesTheOptionalBridgeVersion()
    {
        var json = """
            {"robotId":"amr_01","streamId":"11111111-1111-1111-1111-111111111111","seq":1,"reportedAt":"2026-12-10T03:00:00Z",
             "mapKey":"campus-v1","frameId":"map","status":"IDLE","bridgeCommit":"84adbfedde","bridgeBuild":754}
            """;
        var report = JsonSerializer.Deserialize<FleetSyncRequest>(json, new JsonSerializerOptions(JsonSerializerDefaults.Web))!.ToReport();
        Assert.Equal(("84adbfedde", (int?)754), (report.BridgeCommit, report.BridgeBuild));
    }

    [SchemaV11Fact]
    public async Task BridgeVersion_IsStoredOnChangeOnly_AndShownWithItsStatus()
    {
        await using var h = await Harness.Create();
        var first = await h.Robot(First);
        var stream = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;
        FleetTelemetryReport Report(long seq, string? commit, int? build) =>
            new(First, stream, seq, now.AddSeconds(seq), h.PilotMap.MapKey, h.PilotMap.FrameId, null, "IDLE", null, true, true, null, 95,
                BridgeCommit: commit, BridgeBuild: build);
        Task Sync(long seq, string? commit, int? build) => h.Send(new SyncFleetTelemetry(
            new FleetRobotIdentity(First, "PHYSICAL", first.DisplayName, false, h.PilotMap.MapKey, h.PilotMap.FrameId),
            Report(seq, commit, build), first.CredentialHash!, IsConnectionConfirmedForCredential: true));

        await Sync(1, "84ADBFEDDE", 754);
        var after = (await h.Send(new ListPhysicalRobotsQuery(false))).Single(r => r.RobotCode == First);
        Assert.Equal(("84adbfedde", (int?)754, BridgeVersionStatuses.Current), (after.Bridge!.Commit, after.Bridge.Build, after.Bridge.Status));
        Assert.NotNull(after.Bridge.SeenAt);

        // The same pair again, or a report without one: no write, RowVersion unchanged.
        await Sync(2, "84adbfedde", 754);
        await Sync(3, null, null);
        var same = (await h.Send(new ListPhysicalRobotsQuery(false))).Single(r => r.RobotCode == First);
        Assert.Equal((after.RowVersion, after.Bridge.SeenAt), (same.RowVersion, same.Bridge!.SeenAt));

        // A new runtime replaces it; a commit without a build clears the build.
        await Sync(4, "0ed399f0aa", null);
        var updated = (await h.Send(new ListPhysicalRobotsQuery(false))).Single(r => r.RobotCode == First);
        Assert.Equal(("0ed399f0aa", (int?)null), (updated.Bridge!.Commit, updated.Bridge.Build));
        Assert.NotEqual(after.RowVersion, updated.RowVersion);
    }

    [SchemaV11Fact]
    public async Task RobotHostIdentity_PersistsAcrossSyncDiagnosticsMoveAndSwitchBack()
    {
        await using var h = await Harness.Create();
        var first = await h.Robot(First);
        var second = await h.Robot(Second);
        var now = DateTimeOffset.UtcNow;

        // 1. Robot A reports host identity via Fleet Sync
        var firstStreamId = Guid.NewGuid();
        var syncFirst = await h.Send(new SyncFleetTelemetry(
            new FleetRobotIdentity(First, "PHYSICAL", first.DisplayName, false, h.PilotMap.MapKey, h.PilotMap.FrameId),
            new FleetTelemetryReport(First, firstStreamId, 1, now, h.PilotMap.MapKey, h.PilotMap.FrameId,
                null, "IDLE", null, true, true, null, 95, null, "AABBCCDD11223344", "minipc-01"),
            first.CredentialHash!, IsConnectionConfirmedForCredential: true));
        Assert.False(syncFirst.Duplicate);

        var list1 = await h.Send(new ListPhysicalRobotsQuery(false));
        var a1 = list1.Single(r => r.RobotCode == First);
        Assert.Equal("aabbccdd11223344", a1.LastHostId);
        Assert.Equal("minipc-01", a1.LastHostname);
        Assert.NotNull(a1.HostSeenAt);
        Assert.Null(a1.HostMovedToRobotId);

        // 1b. Repeated identical Fleet Sync tick does not update dbo.Robots or bump RowVersion
        var rowVersionAfterFirst = a1.RowVersion;
        await h.Send(new SyncFleetTelemetry(
            new FleetRobotIdentity(First, "PHYSICAL", first.DisplayName, false, h.PilotMap.MapKey, h.PilotMap.FrameId),
            new FleetTelemetryReport(First, firstStreamId, 2, now.AddSeconds(1), h.PilotMap.MapKey, h.PilotMap.FrameId,
                null, "IDLE", null, true, true, null, 95, null, "aabbccdd11223344", "minipc-01"),
            first.CredentialHash!, IsConnectionConfirmedForCredential: true));
        var list1b = await h.Send(new ListPhysicalRobotsQuery(false));
        Assert.Equal(rowVersionAfterFirst, list1b.Single(r => r.RobotCode == First).RowVersion);

        // 2. Same hostId appears on Robot B via Diagnostics -> Robot A marked moved to B
        var diagSecond = await h.Send(new IngestRobotDiagnostics(
            new FleetRobotIdentity(Second, "PHYSICAL", second.DisplayName, false, h.OtherMap.MapKey, h.OtherMap.FrameId),
            new RobotDiagnosticsReport(Second, now, null, null, null, "aabbccdd11223344", "minipc-01")));
        Assert.True(diagSecond.Accepted);

        var list2 = await h.Send(new ListPhysicalRobotsQuery(false));
        var a2 = list2.Single(r => r.RobotCode == First);
        var b2 = list2.Single(r => r.RobotCode == Second);
        Assert.Equal("aabbccdd11223344", b2.LastHostId);
        Assert.Null(b2.HostMovedToRobotId);
        Assert.Equal(second.Id, a2.HostMovedToRobotId);
        Assert.Equal(Second, a2.HostMovedToRobotCode);
        Assert.Equal(second.DisplayName, a2.HostMovedToRobotDisplayName);
        Assert.NotNull(a2.HostMovedAt);

        // 3. Switching back: Robot A reports same hostId again -> A cleared, B marked moved to A
        await h.Send(new SyncFleetTelemetry(
            new FleetRobotIdentity(First, "PHYSICAL", first.DisplayName, false, h.PilotMap.MapKey, h.PilotMap.FrameId),
            new FleetTelemetryReport(First, Guid.NewGuid(), 1, now.AddSeconds(2), h.PilotMap.MapKey, h.PilotMap.FrameId,
                null, "IDLE", null, true, true, null, 94, null, "aabbccdd11223344", "minipc-01"),
            first.CredentialHash!, IsConnectionConfirmedForCredential: true));

        var list3 = await h.Send(new ListPhysicalRobotsQuery(false));
        var a3 = list3.Single(r => r.RobotCode == First);
        var b3 = list3.Single(r => r.RobotCode == Second);
        Assert.Null(a3.HostMovedToRobotId);
        Assert.Null(a3.HostMovedAt);
        Assert.Equal(first.Id, b3.HostMovedToRobotId);
        Assert.Equal(First, b3.HostMovedToRobotCode);
        Assert.NotNull(b3.HostMovedAt);

        await using var db = h.Context();
        var audits = await db.AuditLogs.AsNoTracking()
            .Where(a => a.Action == IFleetRobotHostTracker.HostChangedAuditAction)
            .ToArrayAsync();
        Assert.Equal(5, audits.Length);
    }
}
