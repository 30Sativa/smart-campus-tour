using System.IO.Compression;
using System.Text;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetSync.Commands.ConfirmConnectionOnPoll;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.UploadEditedMapPackage;
using SmartCampus.Application.Features.MapPoi.MapPackage;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapVersions;
using SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Mapping.Commands.CancelMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.ReceiveMappingPreview;
using SmartCampus.Application.Features.Mapping.Commands.StartMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.StopMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.UploadScannedMapPackage;
using SmartCampus.Application.Features.Mapping.Queries.GetMappingSession;
using SmartCampus.Domain.Entities;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0092 end to end on SQL Server: an unassigned robot connects by polling, scans, and its map becomes a version.</summary>
public sealed partial class RobotIntegritySqlTests
{
    [SchemaV11Fact]
    public async Task RobotMapScan_FromConnectionToRobotScanVersion_AndTheEditedCopy()
    {
        await using var h = await Harness.Create();
        // 1. A robot that holds a map does not scan (it is online, so the map is the reason).
        var first = await h.Robot(First);
        await h.Polled(First);
        var assigned = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new StartMappingSessionCommand(
            h.TechnicalId, Guid.NewGuid(), first.Id, "pilot", null)));
        Assert.Equal("ROBOT_MAP_ASSIGNED", assigned.Code);

        // 2. A freshly set-up robot without a map is not connected until its first poll with the current key.
        await h.Database.ExecuteAsync($"""
            UPDATE dbo.Robots SET FirstAcceptedSyncAt = NULL, FirstAcceptedMapKey = NULL, FirstAcceptedFrameId = NULL,
                AssignedMapVersionId = NULL, AssignedAreaKey = NULL, MapAssignedAt = NULL, MapAssignedByUserId = NULL
            WHERE RobotCode = '{Second}';
            """);
        var second = await h.Robot(Second);
        var unconnected = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new StartMappingSessionCommand(
            h.TechnicalId, Guid.NewGuid(), second.Id, null, new NewMappingArea("tang-9", "Tầng 9"))));
        Assert.Equal("ROBOT_CREDENTIAL_NOT_CONFIRMED", unconnected.Code);
        Assert.False(await h.Send(new ConfirmFleetConnectionOnPoll(Second, new byte[32].Select((_, i) => (byte)(i + 1)).ToArray())));
        Assert.True(await h.Send(new ConfirmFleetConnectionOnPoll(Second, second.CredentialHash!)));
        second = await h.Robot(Second);
        Assert.NotNull(second.FirstAcceptedSyncAt);
        Assert.Null(second.FirstAcceptedMapKey);

        // 2b. Confirmed but not polling: offline. An idle poll without telemetry is refused (no stream yet) yet still
        // proves the robot online, because the FleetRobot scheme already verified its current key.
        var offline = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new StartMappingSessionCommand(
            h.TechnicalId, Guid.NewGuid(), second.Id, null, new NewMappingArea("tang-9", "Tầng 9"))));
        Assert.Equal("ROBOT_OFFLINE", offline.Code);
        Assert.Equal("STREAM_NOT_CURRENT",
            (await Assert.ThrowsAsync<ConflictException>(() => h.Send(new PollRobotCommandCommand(Second, Guid.NewGuid())))).Code);
        var listed = (await h.Send(new ListPhysicalRobotsQuery(false))).Single(r => r.RobotCode == Second);
        Assert.NotNull(listed.LastPollAt);
        Assert.Equal(new MappingStartView(true, null), listed.MappingStart);

        // 3. Start: a session RUNNING and a StartMapping with Purpose MAPPING; the robot takes no map while it scans.
        var session = await h.Send(new StartMappingSessionCommand(h.TechnicalId, Guid.NewGuid(), second.Id, null,
            new NewMappingArea("tang-9", "Tầng 9")));
        Assert.Equal(MappingSessionStates.Running, session.State);
        var mapping = await Assert.ThrowsAsync<ConflictException>(() => h.Assign(Second, h.OtherMap.Id));
        Assert.Equal("ROBOT_MAPPING", mapping.Code);
        var robots = await h.Send(new ListPhysicalRobotsQuery(false));
        Assert.Equal(session.Id, robots.Single(r => r.RobotCode == Second).ActiveMappingSession?.Id);
        Assert.Equal(SmartCampus.Application.Features.FleetSync.FleetConnectionStatus.AwaitingData, robots.Single(r => r.RobotCode == Second).ConnectionStatus);

        // 4. The robot polls without telemetry, gets StartMapping and reports the scan running.
        var stream = Guid.NewGuid();
        var start = await h.Send(new PollRobotCommandCommand(Second, stream));
        Assert.Equal(RobotCommandKinds.StartMapping, start.Command!.Kind);
        Assert.Equal(RobotCommandPurposes.Mapping, start.Command.Purpose);
        Assert.Equal(new MappingCommandWire(session.Id, "tang-9", false), start.Mapping);
        await h.Send(new ReportCommandResultCommand(Second, start.Command.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow));

        // 4b. A preview frame with the grid and the pose: the session view shows the live scan status.
        var grid = new MappingPreviewGrid(400, 300, 0.05, -10, -7.5, 1, 1200);
        Assert.True((await h.Send(new ReceiveMappingPreviewCommand(Second, session.Id, DateTimeOffset.UtcNow, PngHeaderOnly(400, 300), grid,
            new MappingRobotPose(1.5, -2, 0.25)))).Accepted);
        var live = await h.Send(new GetMappingSessionQuery(session.Id));
        Assert.Equal(RobotCommandStates.Arrived, live.StartCommand?.Status);
        Assert.Null(live.StopCommand);
        Assert.NotNull(live.LastPollAt);
        Assert.Equal(1200, live.KnownCells);
        Assert.Equal(0.05, live.Resolution);
        Assert.NotNull(live.LastMapChangeAt);
        Assert.Equal(new MappingRobotPose(1.5, -2, 0.25), live.RobotPose);
        Assert.Equal(1, live.PreviewImage?.CellsPerPixel);

        // 5. Kết thúc: SAVING, the robot gets the save-first StopMapping, uploads the package, then reports ARRIVED.
        var saving = await h.Send(new StopMappingSessionCommand(h.TechnicalId, session.Id));
        Assert.Equal(MappingSessionStates.Saving, saving.State);
        Assert.Equal(RobotCommandStates.Pending, saving.StopCommand?.Status);
        var stop = await h.Send(new PollRobotCommandCommand(Second, stream));
        Assert.Equal(RobotCommandKinds.StopMapping, stop.Command!.Kind);
        Assert.False(stop.Mapping!.Discard);
        var uploaded = await h.Send(new UploadScannedMapPackageCommand(Second, session.Id, MapPackage("scan-1")));
        Assert.NotNull(uploaded.Version);
        Assert.Equal((null, Second), (uploaded.Version!.ReplacedVersionNumber, uploaded.Version.ReassignedRobotCode));
        await h.Send(new ReportCommandResultCommand(Second, stop.Command.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow,
            new MapLoadResultPayload(uploaded.Version!.MapVersionId, uploaded.Version.Sha256, null, null, null)));

        await using (var db = h.Context())
        {
            var stored = await db.MappingSessions.AsNoTracking().SingleAsync(m => m.Id == session.Id);
            Assert.Equal(MappingSessionStates.Completed, stored.State);
            var version = await db.MapVersions.AsNoTracking().SingleAsync(m => m.Id == uploaded.Version.MapVersionId);
            Assert.Equal("ROBOT_SCAN", version.Source);
            Assert.Equal(second.Id, version.ScannedByRobotId);
            Assert.Equal(stored.StartedAt, version.ScanStartedAt);
            Assert.NotNull(version.ScanEndedAt);
            Assert.Equal(h.TechnicalId, version.UploadedByUserId);
            // ADR-0101: a free robot scanning an area nobody holds takes the new version at once, dispatch off, and its
            // LoadMap is queued once StopMapping closes (the only open command).
            var scanner = await db.Robots.AsNoTracking().SingleAsync(r => r.Id == second.Id);
            Assert.Equal(version.Id, scanner.AssignedMapVersionId);
            Assert.Equal("tang-9", scanner.AssignedAreaKey);
            Assert.False(scanner.IsDispatchEnabled);
            var load = await db.RobotCommands.AsNoTracking().SingleAsync(c => c.RobotId == second.Id && c.IsOpen);
            Assert.Equal(RobotCommandKinds.LoadMap, load.Kind);
            Assert.Equal(version.Id, load.MapVersionId);
            // Insert-only for campus_tour_app (no column UPDATE grant): writing it at the save answered 500 in production.
            Assert.False(stored.ReassignRobotAfterSave);
            Assert.True(await db.AuditLogs.AnyAsync(a => a.RobotId == second.Id
                && a.Action == UploadScannedMapPackageCommandHandler.AutoAssignAuditAction));
            // Older versions keep Source UPLOAD (the column default).
            Assert.Equal("UPLOAD", (await db.MapVersions.AsNoTracking().SingleAsync(m => m.Id == h.PilotMap.Id)).Source);
        }

        // 6. Tải bản chỉnh: the next version of the same area, Source EDITED; refused on an uploaded version.
        var edited = await h.Send(new UploadEditedMapPackageCommand(h.TechnicalId, uploaded.Version.MapVersionId, Guid.NewGuid(), MapPackage("scan-1-edit")));
        Assert.Equal(MapVersionSources.Edited, edited.Source);
        Assert.Equal(uploaded.Version.MapVersionId, edited.SourceMapVersionId);
        Assert.Equal("tang-9", edited.AreaKey);
        var notEditable = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new UploadEditedMapPackageCommand(
            h.TechnicalId, h.PilotMap.Id, Guid.NewGuid(), MapPackage("pilot-edit"))));
        Assert.Equal("MAP_SOURCE_NOT_EDITABLE", notEditable.Code);

        // 7. The robot held the unchecked scan, so Rule A1 already moved it to the edited copy; assigning it again changes nothing.
        Assert.Equal(edited.Id, (await h.Robot(Second)).AssignedMapVersionId);
        await h.Assign(Second, edited.Id);
    }

    [SchemaV11Fact]
    public async Task RescanAreaHoldingUncheckedVersion_AutoUnassignsRobot_Unloads_Scans_AndReassignsNewVersion()
    {
        await using var h = await Harness.Create();
        const string areaKey = "phong-co-huong-1";
        const string areaName = "Phòng Cô Hương 1";
        var v1 = await h.Send(new CreateMapVersionCommand(h.TechnicalId,
            new(areaKey, areaName, Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("phong-co-huong-1-v1"), areaKey, 1))));
        var v2 = await h.Send(new CreateMapVersionCommand(h.TechnicalId,
            new(areaKey, areaName, Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("phong-co-huong-1-v2"), areaKey, 1))));
        Assert.Equal((1, 2), (v1.VersionNumber, v2.VersionNumber));

        // Assign Second to unchecked v2 and settle its initial LoadMap command so it cleanly holds v2.
        await h.Assign(Second, v2.Id);
        await h.Polled(Second);
        var stream = Guid.NewGuid();
        var initialLoad = await h.Send(new PollRobotCommandCommand(Second, stream));
        Assert.Equal(RobotCommandKinds.LoadMap, initialLoad.Command!.Kind);
        await h.Send(new ReportCommandResultCommand(Second, initialLoad.Command.Id, null, stream,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow));

        var second = await h.Robot(Second);
        Assert.Equal((v2.Id, areaKey), (second.AssignedMapVersionId, second.AssignedAreaKey));

        // A2: rescanning the same area holding unchecked v2 auto-unassigns both columns (CK_Robots_AssignedArea_Complete).
        var session = await h.Send(new StartMappingSessionCommand(h.TechnicalId, Guid.NewGuid(), second.Id, areaKey, null));
        Assert.Equal(MappingSessionStates.Running, session.State);
        Assert.True(session.ReassignRobotAfterSave);
        Assert.Equal(2, session.ReplacedVersionNumber);
        Assert.Null(session.StartCommand);

        await using (var db = h.Context())
        {
            var unassigned = await db.Robots.AsNoTracking().SingleAsync(r => r.Id == second.Id);
            Assert.Null(unassigned.AssignedMapVersionId);
            Assert.Null(unassigned.AssignedAreaKey);
            Assert.Null(unassigned.MapAssignedAt);
            Assert.Null(unassigned.MapAssignedByUserId);
        }

        // First poll receives unload LoadMap(null).
        var unload = await h.Send(new PollRobotCommandCommand(Second, stream));
        Assert.Equal(RobotCommandKinds.LoadMap, unload.Command!.Kind);
        Assert.Null(unload.Command.MapVersionId);
        await h.Send(new ReportCommandResultCommand(Second, unload.Command.Id, null, stream,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow));

        // Next poll queues and delivers StartMapping.
        var start = await h.Send(new PollRobotCommandCommand(Second, stream));
        Assert.Equal(RobotCommandKinds.StartMapping, start.Command!.Kind);
        Assert.Equal(areaKey, start.Mapping!.AreaKey);
        await h.Send(new ReportCommandResultCommand(Second, start.Command.Id, null, stream,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow));

        // Stop, upload v3, report ARRIVED -> A1/A2 reassigns Second to v3 (both AssignedMapVersionId and AssignedAreaKey) and retires v2.
        await h.Send(new StopMappingSessionCommand(h.TechnicalId, session.Id));
        var stop = await h.Send(new PollRobotCommandCommand(Second, stream));
        Assert.Equal(RobotCommandKinds.StopMapping, stop.Command!.Kind);
        var uploaded = await h.Send(new UploadScannedMapPackageCommand(Second, session.Id, MapPackage("phong-co-huong-1-v3")));
        Assert.NotNull(uploaded.Version);
        Assert.Equal(3, uploaded.Version!.VersionNumber);
        await h.Send(new ReportCommandResultCommand(Second, stop.Command.Id, null, stream,
            CommandResultPhases.Terminal, RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow,
            new MapLoadResultPayload(uploaded.Version.MapVersionId, uploaded.Version.Sha256, null, null, null)));

        await using (var db = h.Context())
        {
            var storedSession = await db.MappingSessions.AsNoTracking().SingleAsync(m => m.Id == session.Id);
            Assert.Equal(MappingSessionStates.Completed, storedSession.State);
            Assert.Equal(uploaded.Version.MapVersionId, storedSession.ResultMapVersionId);

            var reassigned = await db.Robots.AsNoTracking().SingleAsync(r => r.Id == second.Id);
            Assert.Equal(uploaded.Version.MapVersionId, reassigned.AssignedMapVersionId);
            Assert.Equal(areaKey, reassigned.AssignedAreaKey);

            var retiredV2 = await db.MapVersions.AsNoTracking().SingleAsync(m => m.Id == v2.Id);
            Assert.NotNull(retiredV2.RetiredAt);
            Assert.Equal("replaced_by v3", retiredV2.RetirementReason);

            Assert.True(await db.RobotCommands.AsNoTracking().AnyAsync(c =>
                c.RobotId == second.Id && c.Kind == RobotCommandKinds.LoadMap && c.MapVersionId == uploaded.Version.MapVersionId && c.IsOpen));
            Assert.True(await db.AuditLogs.AsNoTracking().AnyAsync(a =>
                a.Action == "MAP_VERSION_REPLACED_UNCHECKED" && a.EntityId == uploaded.Version.MapVersionId.ToString("D")));
        }
    }

    [SchemaV11Fact]
    public async Task UploadToAnExistingArea_IsAnEditOfItsNewestVersion_AndANewAreaHasNoSource()
    {
        await using var h = await Harness.Create();
        // The harness uploaded pilot v1, pilot v2 and other v1 through POST technical/map-versions.
        Assert.Equal((MapVersionSources.Upload, null), (h.PilotMap.Source, h.PilotMap.SourceMapVersionId));
        Assert.Equal((MapVersionSources.Edited, h.PilotMap.Id, 1), (h.PilotMapV2.Source, h.PilotMapV2.SourceMapVersionId, h.PilotMapV2.SourceVersionNumber));
        Assert.Equal((MapVersionSources.Upload, null), (h.OtherMap.Source, h.OtherMap.SourceMapVersionId));

        var v3 = await h.Send(new CreateMapVersionCommand(h.TechnicalId, new("pilot", "Pilot", Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("pilot-3"), "pilot", 2))));
        Assert.Equal((3, MapVersionSources.Edited, h.PilotMapV2.Id, 2), (v3.VersionNumber, v3.Source, v3.SourceMapVersionId, v3.SourceVersionNumber));
        await using (var db = h.Context())
        {
            var stored = await db.MapVersions.AsNoTracking().SingleAsync(m => m.Id == v3.Id);
            Assert.Equal((MapVersionSources.Edited, h.PilotMapV2.Id), (stored.Source, stored.SourceMapVersionId));
        }
        var listed = (await h.Send(new ListMapVersionsQuery("pilot", 10, false))).Single(item => item.Map.Id == v3.Id);
        Assert.Equal((h.PilotMapV2.Id, 2), (listed.Map.SourceMapVersionId, listed.Map.SourceVersionNumber));
    }

    [SchemaV11Fact]
    public async Task RobotMapScan_ABridgeThatCannotParseStartMapping_FailsTheSessionWithBadCommand()
    {
        await using var h = await Harness.Create();
        await h.Database.ExecuteAsync($"UPDATE dbo.Robots SET AssignedMapVersionId = NULL, AssignedAreaKey = NULL, MapAssignedAt = NULL, MapAssignedByUserId = NULL WHERE RobotCode = '{Second}';");
        var second = await h.Robot(Second);
        await h.Polled(Second);
        var session = await h.Send(new StartMappingSessionCommand(h.TechnicalId, Guid.NewGuid(), second.Id, "other", null));
        var stream = Guid.NewGuid();
        var start = await h.Send(new PollRobotCommandCommand(Second, stream));
        Assert.Equal(RobotCommandKinds.StartMapping, start.Command!.Kind);

        // DELIVERED, never ACCEPTED: the terminal failure is taken directly, and a repeat is a duplicate.
        var ack = await h.Send(new ReportCommandResultCommand(Second, start.Command.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Failed, MappingEndReasons.BadCommand, DateTimeOffset.UtcNow));
        Assert.Equal((true, false, RobotCommandStates.Failed), (ack.Accepted, ack.Duplicate, ack.CommandState));
        var repeat = await h.Send(new ReportCommandResultCommand(Second, start.Command.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Failed, MappingEndReasons.BadCommand, DateTimeOffset.UtcNow));
        Assert.True(repeat.Duplicate);

        var failed = await h.Send(new GetMappingSessionQuery(session.Id));
        Assert.Equal((MappingSessionStates.Failed, "BAD_COMMAND"), (failed.State, failed.EndReason));
        Assert.Equal((RobotCommandStates.Failed, "BAD_COMMAND"), (failed.StartCommand?.Status, failed.StartCommand?.FailureReason));
        await using var db = h.Context();
        Assert.False(await db.RobotCommands.AnyAsync(c => c.RobotId == second.Id && c.IsOpen));
    }

    [SchemaV11Fact]
    public async Task RobotMapScan_CancelWhileScanning_QueuesADiscard_AndAFailedStartLeavesNoVersion()
    {
        await using var h = await Harness.Create();
        await h.Database.ExecuteAsync($"UPDATE dbo.Robots SET AssignedMapVersionId = NULL, AssignedAreaKey = NULL, MapAssignedAt = NULL, MapAssignedByUserId = NULL WHERE RobotCode = '{Second}';");
        var second = await h.Robot(Second);
        await h.Polled(Second);
        var session = await h.Send(new StartMappingSessionCommand(h.TechnicalId, Guid.NewGuid(), second.Id, "other", null));
        var stream = Guid.NewGuid();
        var start = await h.Send(new PollRobotCommandCommand(Second, stream));
        await h.Send(new ReportCommandResultCommand(Second, start.Command!.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow));

        var cancelled = await h.Send(new CancelMappingSessionCommand(h.TechnicalId, session.Id, "Sai khu vực"));
        Assert.Equal(MappingSessionStates.Cancelled, cancelled.State);
        var discard = await h.Send(new PollRobotCommandCommand(Second, stream));
        Assert.True(discard.Mapping!.Discard);
        await h.Send(new ReportCommandResultCommand(Second, discard.Command!.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Cancelled, null, DateTimeOffset.UtcNow));

        var retry = await h.Send(new StartMappingSessionCommand(h.TechnicalId, Guid.NewGuid(), second.Id, "other", null));
        var startAgain = await h.Send(new PollRobotCommandCommand(Second, stream));
        await h.Send(new ReportCommandResultCommand(Second, startAgain.Command!.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Failed, "LAUNCH_FAILED", DateTimeOffset.UtcNow));

        await using var db = h.Context();
        var failed = await db.MappingSessions.AsNoTracking().SingleAsync(m => m.Id == retry.Id);
        Assert.Equal(MappingSessionStates.Failed, failed.State);
        Assert.Equal("LAUNCH_FAILED", failed.EndReason);
        Assert.Null(failed.ResultMapVersionId);
        Assert.False(await db.MapVersions.AnyAsync(m => m.Source == "ROBOT_SCAN"));
    }

    [SchemaV11Fact]
    public async Task BrowserDownload_StampsAreaAndVersion_RejectsCrossAreaUpload_AndStripsOnSameAreaUpload()
    {
        await using var h = await Harness.Create();
        var testbeataV1 = await h.Send(new CreateMapVersionCommand(h.TechnicalId,
            new("testbeata", "Test Beata", Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("tb-v1"), "testbeata", 1))));
        await h.Send(new CreateMapVersionCommand(h.TechnicalId,
            new("thuvien", "Thư viện", Guid.NewGuid(), MapPackageStamp.Stamp(MapPackage("tv-v1"), "thuvien", 1))));

        var downloaded = await h.Send(new GetMapPackageQuery(testbeataV1.Id));
        var editedZip = ReplacePgmCommentInZip(downloaded.Bytes, "tb-v1-edited");

        var crossArea = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new CreateMapVersionCommand(h.TechnicalId,
            new("thuvien", "Thư viện", Guid.NewGuid(), editedZip))));
        Assert.Equal(CreateMapVersionCommandHandler.PackageFromOtherAreaCode, crossArea.Code);

        var v2 = await h.Send(new CreateMapVersionCommand(h.TechnicalId,
            new("testbeata", "Test Beata", Guid.NewGuid(), editedZip)));
        Assert.Equal(2, v2.VersionNumber);
        Assert.Equal(MapVersionSources.Edited, v2.Source);
        Assert.Equal(testbeataV1.Id, v2.SourceMapVersionId);
        Assert.Equal(1, v2.SourceVersionNumber);

        await using var db = h.Context();
        var stored = await db.MapVersions.AsNoTracking().SingleAsync(m => m.Id == v2.Id);
        var extracted = MapPackageStamp.ExtractAndStrip(stored.PackageBytes);
        Assert.Null(extracted.AreaKey);
        Assert.Null(extracted.FromVersion);
    }

    private static byte[] ReplacePgmCommentInZip(byte[] zipBytes, string newMarker)
    {
        using var input = new MemoryStream(zipBytes, writable: false);
        using var inArchive = new ZipArchive(input, ZipArchiveMode.Read, leaveOpen: false);
        using var output = new MemoryStream();
        using (var outArchive = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var entry in inArchive.Entries)
            {
                var outEntry = outArchive.CreateEntry(entry.Name);
                using var outStream = outEntry.Open();
                if (entry.Name.EndsWith(".pgm", StringComparison.OrdinalIgnoreCase))
                {
                    outStream.Write(Encoding.ASCII.GetBytes($"P2\n# {newMarker}\n4 4\n255\n254 254 254 254\n254 254 254 254\n254 254 254 254\n254 254 254 254\n"));
                }
                else
                {
                    using var inStream = entry.Open();
                    inStream.CopyTo(outStream);
                }
            }
        }
        return output.ToArray();
    }

    /// <summary>The PNG signature and IHDR the preview check reads; the frame is never decoded.</summary>
    private static byte[] PngHeaderOnly(int width, int height)
    {
        var png = new byte[33];
        new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, (byte)'I', (byte)'H', (byte)'D', (byte)'R' }.CopyTo(png, 0);
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(png.AsSpan(16), width);
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(png.AsSpan(20), height);
        return png;
    }
}
