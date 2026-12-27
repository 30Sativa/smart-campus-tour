using System.IO.Compression;
using System.Text;
using System.Text.Json;
using MediatR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SmartCampus.Application;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Commands.ChangePhysicalRobotMapAssignment;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.DeleteMapArea;
using SmartCampus.Application.Features.MapPoi.Commands.RecordMapDeployment;
using SmartCampus.Application.Features.MapPoi.Commands.RestoreMapArea;
using SmartCampus.Application.Features.MapPoi.Commands.RetireMapArea;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapPackage;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapVersion;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapVersions;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure;
using SmartCampus.Infrastructure.Persistence;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// ADR-0097: "Ngừng sử dụng khu vực" retires every version still in use; "Xóa khu vực" deletes only an area nothing refers to.
/// </summary>
public sealed class MapAreaLifecycleSqlTests
{
    private const string First = "amr_first";

    [SchemaV11Fact]
    public async Task ConcurrentFirstVersionImports_OnlyOneRequestCanCreateV1()
    {
        await using var h = await Harness.Create();
        async Task<(MapVersionView? Result, ConflictException? Error)> Import(string marker)
        {
            var bytes = MapPackageStamp.ExtractAndStrip(MapPackage("first-import", marker)).CleanPackageBytes;
            try
            {
                return (await h.Send(new CreateMapVersionCommand(h.TechnicalId,
                    new("first-import", "Nhập lần đầu", Guid.NewGuid(), bytes, false, true))), null);
            }
            catch (ConflictException error) { return (null, error); }
        }

        var attempts = await Task.WhenAll(Import("external-a"), Import("external-b"));

        Assert.Single(attempts, attempt => attempt.Result is not null);
        Assert.Equal(CreateMapVersionCommandHandler.AreaAlreadyHasVersionsCode, Assert.Single(attempts, attempt => attempt.Error is not null).Error!.Code);
        await using var db = h.Context();
        Assert.Equal(1, await db.MapAreas.CountAsync(area => area.AreaKey == "first-import"));
        var created = await db.MapVersions.AsNoTracking().SingleAsync(map => map.AreaKey == "first-import");
        Assert.Equal(1, created.VersionNumber);
        Assert.Equal(MapVersionSources.Upload, created.Source);
        Assert.Equal(0, await db.MapVersions.CountAsync(map => map.AreaKey == "first-import" && map.VersionNumber != 1));
    }

    [SchemaV11Fact]
    public async Task Delete_AnEmptyArea_RemovesTheArea_ItsVersions_AndItsFinishedScanSession()
    {
        await using var h = await Harness.Create();
        var v1 = await h.Upload("trong", "Khu trống", "empty-1");
        var v2 = await h.Upload("trong", "Khu trống", "empty-2");
        var (sessionId, startId, stopId) = await h.InsertCompletedScanSession("trong", v2.Id);

        Assert.True(Assert.Single(await h.Send(new ListMapAreasQuery()), area => area.AreaKey == "trong").CanDelete);
        // The pilot area has a deployment check and an assignment, so the list does not offer to delete it.
        Assert.False(Assert.Single(await h.Send(new ListMapAreasQuery()), area => area.AreaKey == "pilot").CanDelete);

        var deleted = await h.Send(new DeleteMapAreaCommand(h.TechnicalId, "trong"));

        Assert.Equal(("trong", "Khu trống", 2, 1), (deleted.AreaKey, deleted.DisplayName, deleted.DeletedVersionCount, deleted.DeletedMappingSessionCount));
        await using var db = h.Context();
        Assert.False(await db.MapAreas.AnyAsync(area => area.AreaKey == "trong"));
        Assert.False(await db.MapVersions.AnyAsync(map => map.Id == v1.Id || map.Id == v2.Id));
        Assert.False(await db.MappingSessions.AnyAsync(session => session.Id == sessionId));
        Assert.False(await db.RobotCommands.AnyAsync(command => command.Id == startId || command.Id == stopId));
        var audit = await db.AuditLogs.AsNoTracking().SingleAsync(entry => entry.Action == "MAP_AREA_DELETED");
        Assert.Equal(("MapArea", "trong", h.TechnicalId), (audit.EntityType, audit.EntityId, audit.ActorUserId));
        using (var data = JsonDocument.Parse(audit.DataJson!))
        {
            Assert.Equal("Khu trống", data.RootElement.GetProperty("displayName").GetString());
            Assert.Equal(2, data.RootElement.GetProperty("deletedVersionCount").GetInt32());
        }
        // The other area and the robot are untouched.
        Assert.Equal(2, await db.MapVersions.CountAsync(map => map.AreaKey == "pilot"));
        Assert.True(await db.Robots.AnyAsync(robot => robot.RobotCode == First));
    }

    [SchemaV11Fact]
    public async Task Delete_AnAreaWithNoVersion_IsListedWithoutAMap_AndDeleted()
    {
        await using var h = await Harness.Create();
        await h.InsertEmptyArea("chua-co", "Khu chưa có bản đồ");

        var listed = Assert.Single(await h.Send(new ListMapAreasQuery()), area => area.AreaKey == "chua-co");
        Assert.Equal((0, 0, true), (listed.VersionCount, listed.ActiveVersionCount, listed.CanDelete));
        Assert.Empty(listed.DeleteBlockedBy!);

        var deleted = await h.Send(new DeleteMapAreaCommand(h.TechnicalId, "chua-co"));

        Assert.Equal(("chua-co", 0), (deleted.AreaKey, deleted.DeletedVersionCount));
        await using var db = h.Context();
        Assert.False(await db.MapAreas.AnyAsync(area => area.AreaKey == "chua-co"));
        Assert.True(await db.AuditLogs.AnyAsync(entry => entry.Action == "MAP_AREA_DELETED" && entry.EntityId == "chua-co"));
    }

    [SchemaV11Fact]
    public async Task Delete_AnAreaWhoseVersionWasNeverAssignedCheckedOrUsed_IsDeleted()
    {
        await using var h = await Harness.Create();
        var v1 = await h.Upload("moi", "Khu mới", "new-1");
        Assert.True(Assert.Single(await h.Send(new ListMapAreasQuery()), area => area.AreaKey == "moi").CanDelete);

        var deleted = await h.Send(new DeleteMapAreaCommand(h.TechnicalId, "moi"));

        Assert.Equal(1, deleted.DeletedVersionCount);
        await using var db = h.Context();
        Assert.False(await db.MapVersions.AnyAsync(map => map.Id == v1.Id));
    }

    [SchemaV11Fact]
    public async Task Delete_AnAreaWithAPoi_Returns409AreaHasData_AndDeletesNothing()
    {
        await using var h = await Harness.Create();
        await h.Send(new CreatePoiProposalCommand(h.StaffId, new(Guid.NewGuid(),
            new(h.PilotMap.Id, "Thư viện", "Tham quan", null, 1.5m, 2.5m, 0m, "FRONT"), PoiTestNarration.Draft)));

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new DeleteMapAreaCommand(h.TechnicalId, "pilot")));

        Assert.Equal("AREA_HAS_DATA", error.Code);
        Assert.Contains(error.Blockers!, blocker => blocker.Code == "POI" && blocker.Message.EndsWith(": 1", StringComparison.Ordinal));
        Assert.Contains(error.Blockers!, blocker => blocker.Code == "DEPLOYMENT_CHECK");
        Assert.Contains(error.Blockers!, blocker => blocker.Code == "MAP_ASSIGNMENT");
        // The area list names the same things, so the row says what keeps the area.
        var listed = Assert.Single(await h.Send(new ListMapAreasQuery()), area => area.AreaKey == "pilot");
        Assert.False(listed.CanDelete);
        Assert.Contains(new MapAreaDeleteBlocker("POI", 1), listed.DeleteBlockedBy!);
        Assert.Equal(error.Blockers!.Select(blocker => blocker.Code), listed.DeleteBlockedBy!.Select(blocker => blocker.Code));
        await using var db = h.Context();
        Assert.True(await db.MapAreas.AnyAsync(area => area.AreaKey == "pilot"));
        Assert.Equal(2, await db.MapVersions.CountAsync(map => map.AreaKey == "pilot"));
        Assert.False(await db.AuditLogs.AnyAsync(entry => entry.Action == "MAP_AREA_DELETED"));
    }

    [SchemaV11Fact]
    public async Task Delete_IsRefused_ForAnAreaOnceAssignedToARobot_EvenAfterTheAssignmentWasCleared()
    {
        await using var h = await Harness.Create();
        var map = await h.Upload("tung-gan", "Khu từng gán", "assigned-1");
        await h.Assign(First, map.Id);
        await h.Assign(First, null);

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new DeleteMapAreaCommand(h.TechnicalId, "tung-gan")));

        Assert.Equal("AREA_HAS_DATA", error.Code);
        Assert.Equal("MAP_ASSIGNMENT", Assert.Single(error.Blockers!).Code);
        Assert.False(Assert.Single(await h.Send(new ListMapAreasQuery()), area => area.AreaKey == "tung-gan").CanDelete);
    }

    [SchemaV11Fact]
    public async Task Retire_AnAreaARobotIsAssigned_Returns409AreaInUse_AndRetiresNothing()
    {
        await using var h = await Harness.Create();

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new RetireMapAreaCommand(h.TechnicalId, "pilot", new(null))));

        Assert.Equal("AREA_IN_USE", error.Code);
        Assert.Contains(First, error.Message);
        var blocker = Assert.Single(error.Blockers!);
        Assert.Equal(("ROBOT", First), (blocker.Code, blocker.Message));
        await using var db = h.Context();
        Assert.Equal(0, await db.MapVersions.CountAsync(map => map.AreaKey == "pilot" && map.RetiredAt != null));
        Assert.False(await db.AuditLogs.AnyAsync(entry => entry.Action == "MAP_VERSION_RETIRED" || entry.Action == "MAP_AREA_RETIRED"));
    }

    [SchemaV11Fact]
    public async Task Retire_ACleanArea_RetiresEveryVersionInUse_AndRestoreReopensTheNewest()
    {
        await using var h = await Harness.Create();
        await h.Assign(First, null);

        var retired = await h.Send(new RetireMapAreaCommand(h.TechnicalId, "pilot", new(null)));

        Assert.Equal(2, retired.RetiredVersionCount);
        await using (var db = h.Context())
        {
            var versions = await db.MapVersions.AsNoTracking().Where(map => map.AreaKey == "pilot").ToArrayAsync();
            Assert.All(versions, map =>
            {
                Assert.NotNull(map.RetiredAt);
                Assert.Equal(h.TechnicalId, map.RetiredByUserId);
                Assert.Equal(MapAreaLifecycleCodes.DefaultRetireReason, map.RetirementReason);
            });
            Assert.Equal(2, await db.AuditLogs.CountAsync(entry => entry.Action == "MAP_VERSION_RETIRED"));
            Assert.Equal(1, await db.AuditLogs.CountAsync(entry => entry.Action == "MAP_AREA_RETIRED" && entry.EntityId == "pilot"));
        }
        // The area has nothing in use, so it leaves the "Đang dùng" list; a second retire writes nothing.
        Assert.Equal(0, Assert.Single(await h.Send(new ListMapAreasQuery()), area => area.AreaKey == "pilot").ActiveVersionCount);
        Assert.Empty(await h.Send(new ListMapVersionsQuery("pilot", 50)));
        Assert.Equal(0, (await h.Send(new RetireMapAreaCommand(h.TechnicalId, "pilot", new(null)))).RetiredVersionCount);

        var restored = await h.Send(new RestoreMapAreaCommand(h.TechnicalId, "pilot"));

        Assert.Equal(h.PilotMapV2.Id, restored.RestoredVersion?.Id);
        Assert.Equal("ACTIVE", restored.RestoredVersion?.Status);
        Assert.Equal("đã mở: v2", restored.Summary);
        Assert.Empty(restored.SkippedVersions);
        Assert.Equal("RETIRED", (await h.Send(new GetMapVersionQuery(h.PilotMap.Id))).Map.Status);
        await using (var db = h.Context())
        {
            Assert.Null((await db.MapAreas.AsNoTracking().SingleAsync(area => area.AreaKey == "pilot")).ActiveVersionIdAtRetire);
            Assert.Equal(1, await db.AuditLogs.CountAsync(entry => entry.Action == "MAP_VERSION_REOPENED"));
            Assert.Equal(1, await db.AuditLogs.CountAsync(entry => entry.Action == "MAP_AREA_RESTORED"));
        }
    }

    [SchemaV11Fact]
    public async Task Restore_SkipsCollidingV2_AndReopensCleanV1_WithSummary()
    {
        await using var h = await Harness.Create();
        await h.Assign(First, null);

        // Retire "pilot" first so a separate active area ("betea") can carry v2's exact package bytes.
        var retired = await h.Send(new RetireMapAreaCommand(h.TechnicalId, "pilot", new(null)));
        Assert.Equal(2, retired.RetiredVersionCount);
        await using (var db = h.Context())
        {
            var area = await db.MapAreas.AsNoTracking().SingleAsync(item => item.AreaKey == "pilot");
            Assert.Equal(h.PilotMapV2.Id, area.ActiveVersionIdAtRetire);
        }

        var v2Bytes = (await h.Send(new GetMapPackageQuery(h.PilotMapV2.Id, null))).Bytes;
        var beteaBytes = MapPackageStamp.Stamp(MapPackageStamp.ExtractAndStrip(v2Bytes).CleanPackageBytes, "betea", 1);
        await h.Send(new CreateMapVersionCommand(h.TechnicalId, new("betea", "Betea", Guid.NewGuid(), beteaBytes)));

        var restored = await h.Send(new RestoreMapAreaCommand(h.TechnicalId, "pilot"));

        Assert.Equal(h.PilotMap.Id, restored.RestoredVersion?.Id);
        Assert.Equal([h.PilotMap.Id], restored.RestoredVersions.Select(item => item.Id));
        var skipped = Assert.Single(restored.SkippedVersions);
        Assert.Equal((h.PilotMapV2.Id, 2, "trùng gói Betea · v1"), (skipped.MapVersionId, skipped.VersionNumber, skipped.Reason));
        Assert.Equal("đã mở: v1; bỏ qua: v2 (trùng gói Betea · v1)", restored.Summary);
        Assert.Equal("ACTIVE", (await h.Send(new GetMapVersionQuery(h.PilotMap.Id))).Map.Status);
        Assert.Equal("RETIRED", (await h.Send(new GetMapVersionQuery(h.PilotMapV2.Id))).Map.Status);
        await using (var db = h.Context())
            Assert.Null((await db.MapAreas.AsNoTracking().SingleAsync(area => area.AreaKey == "pilot")).ActiveVersionIdAtRetire);
    }

    // Uploads must carry the area stamp a system download adds (PACKAGE_NOT_FROM_SYSTEM otherwise).
    private static byte[] MapPackage(string areaKey, string marker)
    {
        var pgm = $"P2\n# {marker}\n4 4\n255\n254 254 254 254\n254 254 254 254\n254 254 254 254\n254 254 254 254\n";
        const string yaml = "image: map.pgm\nmode: trinary\nresolution: 1\norigin: [0, 0, 0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.196\n";
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
            foreach (var (name, text) in new[] { ("map.yaml", yaml), ("map.pgm", pgm) })
            {
                using var entry = archive.CreateEntry(name).Open();
                entry.Write(Encoding.ASCII.GetBytes(text));
            }
        return MapPackageStamp.Stamp(stream.ToArray(), areaKey, 1);
    }

    private sealed class Harness(InitialAdminSeederTests.EmptySchemaDatabase database, ServiceProvider provider, Guid technicalId,
        Guid staffId, MapVersionView pilotMap, MapVersionView pilotMapV2) : IAsyncDisposable
    {
        public Guid TechnicalId => technicalId;
        public Guid StaffId => staffId;
        public MapVersionView PilotMap => pilotMap;
        public MapVersionView PilotMapV2 => pilotMapV2;
        public ApplicationDbContext Context() => new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlServer(database.ConnectionString).Options);

        public static async Task<Harness> Create()
        {
            var database = await InitialAdminSeederTests.EmptySchemaDatabase.CreateAsync();
            var technical = await database.InsertUserAsync(true, username: "area.technical", roles: ["TECHNICAL_STAFF"]);
            var staff = await database.InsertUserAsync(true, username: "area.staff", roles: ["STAFF"]);
            var settings = InvitationPrimitiveTests.ConfigurationValues().ToDictionary(pair => pair.Key, pair => (string?)pair.Value);
            settings["ConnectionStrings:DefaultConnection"] = database.ConnectionString;
            settings["Authentication:Jwt:SigningKey"] = InitialAdminSeederTests.TestJwtSigningKey;
            settings["Tours:Shifts:0:Code"] = "S1"; settings["Tours:Shifts:0:Name"] = "Ca sáng";
            settings["Tours:Shifts:0:Start"] = "08:00"; settings["Tours:Shifts:0:End"] = "10:00";
            var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
            var services = new ServiceCollection();
            services.AddLogging();
            services.AddApplication();
            services.AddSingleton<IConfiguration>(configuration);
            services.AddInfrastructure(configuration);
            services.AddSingleton(new FleetSyncSettings(TimeSpan.FromMinutes(5), TimeSpan.FromSeconds(30), TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(1), TimeSpan.FromSeconds(5)));
            var provider = services.BuildServiceProvider();

            async Task<MapVersionView> Upload(string marker)
            {
                await using var scope = provider.CreateAsyncScope();
                return await scope.ServiceProvider.GetRequiredService<ISender>().Send(
                    new CreateMapVersionCommand(technical.Id, new("pilot", "Tầng 6", Guid.NewGuid(), MapPackage("pilot", marker))));
            }
            var pilot = await Upload("a");
            var pilotV2 = await Upload("b");
            var harness = new Harness(database, provider, technical.Id, staff.Id, pilot, pilotV2);
            await harness.AddRobot(First);
            // The pilot area gets a deployment check and its robot keeps the version assigned (ADR-0066).
            await RobotReadinessTestSupport.AssignAndReportAsync(provider, database.ConnectionString, First, pilot.Id, technical.Id);
            await harness.Send(new RecordMapDeploymentCommand(technical.Id, pilot.Id, new(Guid.NewGuid(), First, pilot.PackageSha256, true, "Kiểm tra triển khai.")));
            return harness;
        }

        public async Task<TResponse> Send<TResponse>(IRequest<TResponse> request)
        {
            await using var scope = provider.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<ISender>().Send(request);
        }

        public Task<MapVersionView> Upload(string areaKey, string areaName, string marker) =>
            Send(new CreateMapVersionCommand(technicalId, new(areaKey, areaName, Guid.NewGuid(), MapPackage(areaKey, marker))));

        public async Task<RobotMapAssignmentView> Assign(string code, Guid? mapVersionId)
        {
            await using var db = Context();
            var robot = await db.Robots.AsNoTracking().SingleAsync(item => item.RobotCode == code);
            return await Send(new ChangePhysicalRobotMapAssignmentCommand(robot.Id, technicalId, Guid.NewGuid(), robot.ConfigVersion, mapVersionId));
        }

        /// <summary>An area with no map version yet, as a scan that never saved leaves one.</summary>
        public Task InsertEmptyArea(string areaKey, string displayName) => database.ExecuteAsync($"""
            INSERT dbo.MapAreas(AreaKey, DisplayName, CreatedByUserId, CreatedAt)
            VALUES (N'{areaKey}', N'{displayName}', '{technicalId:D}', SYSUTCDATETIME());
            """);

        /// <summary>A finished scan exactly as the schema keeps one: the session and its two commands point at each other.</summary>
        public async Task<(Guid SessionId, Guid StartId, Guid StopId)> InsertCompletedScanSession(string areaKey, Guid resultMapVersionId)
        {
            await using var db = Context();
            var robotId = await db.Robots.Where(robot => robot.RobotCode == First).Select(robot => robot.Id).SingleAsync();
            var (sessionId, startId, stopId) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
            await database.ExecuteAsync($"""
                DECLARE @now datetimeoffset(3) = SYSUTCDATETIME();
                INSERT dbo.MappingSessions(Id, RobotId, AreaKey, StartedByUserId, RequestId, StartedAt, State)
                VALUES ('{sessionId:D}', '{robotId:D}', N'{areaKey}', '{technicalId:D}', NEWID(), @now, 'RUNNING');
                INSERT dbo.RobotCommands(Id, RobotId, Purpose, Kind, State, IsOpen, Outcome, MappingSessionId, IssuedAt, DeliveredAt, DeliveredStreamId, CompletedAt)
                VALUES ('{startId:D}', '{robotId:D}', 'MAPPING', 'StartMapping', 'ARRIVED', 0, 'ARRIVED', '{sessionId:D}', @now, @now, NEWID(), @now),
                       ('{stopId:D}', '{robotId:D}', 'MAPPING', 'StopMapping', 'ARRIVED', 0, 'ARRIVED', '{sessionId:D}', @now, @now, NEWID(), @now);
                UPDATE dbo.MappingSessions SET State = 'COMPLETED', EndedAt = @now, ResultMapVersionId = '{resultMapVersionId:D}',
                    StartCommandId = '{startId:D}', StopCommandId = '{stopId:D}'
                WHERE Id = '{sessionId:D}';
                """);
            return (sessionId, startId, stopId);
        }

        private async Task AddRobot(string code)
        {
            await using var db = Context();
            var now = DateTimeOffset.UtcNow;
            db.Robots.Add(new Robot { Id = Guid.NewGuid(), RobotCode = code, SourceType = "PHYSICAL", IsDispatchEnabled = false, CreatedAt = now,
                FirstAcceptedSyncAt = now, FirstAcceptedMapKey = "pilot", FirstAcceptedFrameId = "map", CredentialHash = new byte[32], CredentialHint = "abcd", CredentialIssuedAt = now, CredentialIssuedByUserId = technicalId });
            await db.SaveChangesAsync();
        }

        public async ValueTask DisposeAsync()
        {
            await provider.DisposeAsync();
            await database.DisposeAsync();
        }
    }
}
