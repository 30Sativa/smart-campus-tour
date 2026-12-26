using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.UploadEditedMapPackage;
using SmartCampus.Application.Features.MapPoi.MapPackage;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class MapPackageStampTests
{
    private static readonly Guid ActorId = Guid.Parse("11111111-1111-1111-1111-111111111111");

    [Fact]
    public async Task Download_stamps_browser_package_and_keeps_robot_package_and_db_unchanged()
    {
        var h = new Harness();
        var raw = CreateMapPackage(4, 4, 1m, "v1");
        var v1 = await h.UploadAsync("testbeata", "Test Beata", MapPackageStamp.Stamp(raw, "testbeata", 1));
        var stored = h.Repository.Versions.Single(v => v.Id == v1.Id);
        var originalSha = Convert.ToHexString(stored.PackageSha256).ToLowerInvariant();

        var browser = await h.DownloadAsync(v1.Id, requestingRobotCode: null);
        Assert.Equal(originalSha, browser.Sha256);
        Assert.NotEqual(stored.PackageBytes, browser.Bytes);
        var extracted = MapPackageStamp.ExtractAndStrip(browser.Bytes);
        Assert.Equal("testbeata", extracted.AreaKey);
        Assert.Equal(1, extracted.FromVersion);

        h.Repository.Robots.Add(new Robot
        {
            Id = Guid.NewGuid(),
            RobotCode = "amr-01",
            DisplayName = "AMR 01",
            SourceType = "PHYSICAL",
            AssignedMapVersionId = v1.Id
        });
        var robot = await h.DownloadAsync(v1.Id, requestingRobotCode: "amr-01");
        Assert.Equal(stored.PackageBytes, robot.Bytes);
        Assert.Equal(originalSha, robot.Sha256);
        Assert.Equal(originalSha, Convert.ToHexString(SHA256.HashData(robot.Bytes)).ToLowerInvariant());
    }

    [Fact]
    public async Task Upload_rejects_unstamped_and_other_area_packages()
    {
        var h = new Harness();
        await h.UploadAsync("testbeata", "Test Beata", MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "tb1"), "testbeata", 1));
        await h.UploadAsync("thuvien", "Thư viện", MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "tv1"), "thuvien", 1));

        var unstamped = CreateMapPackage(4, 4, 1m, "external");
        var notFromSystem = await Assert.ThrowsAsync<ConflictException>(() => h.UploadAsync("thuvien", "Thư viện", unstamped));
        Assert.Equal(CreateMapVersionCommandHandler.PackageNotFromSystemCode, notFromSystem.Code);

        var fromOtherArea = MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "from-tb"), "testbeata", 1);
        var otherAreaEx = await Assert.ThrowsAsync<ConflictException>(() => h.UploadAsync("thuvien", "Thư viện", fromOtherArea));
        Assert.Equal(CreateMapVersionCommandHandler.PackageFromOtherAreaCode, otherAreaEx.Code);
        Assert.Contains("Test Beata", otherAreaEx.Message);
    }

    [Fact]
    public async Task CreateFirstVersion_accepts_external_package_for_new_or_persisted_empty_area_and_replays_once()
    {
        var h = new Harness();
        var requestId = Guid.NewGuid();
        var external = CreateMapPackage(4, 4, 1m, "external-v1");

        var created = await h.UploadAsync("phong-moi", "Phòng mới", external, createFirstVersion: true, requestId: requestId);
        var replay = await h.UploadAsync("phong-moi", "Phòng mới", external, createFirstVersion: true, requestId: requestId);

        Assert.Equal((1, MapVersionSources.Upload, null, null), (created.VersionNumber, created.Source, created.SourceMapVersionId, created.SourceVersionNumber));
        Assert.Equal(created.Id, replay.Id);
        Assert.Single(h.Repository.Areas, area => area.AreaKey == "phong-moi");
        Assert.Single(h.Repository.Versions, version => version.AreaKey == "phong-moi");
        Assert.Null(MapPackageStamp.ExtractAndStrip(h.Repository.Versions.Single(version => version.Id == created.Id).PackageBytes).AreaKey);

        h.Repository.Areas.Add(new MapArea { AreaKey = "empty", DisplayName = "Khu trống", CreatedByUserId = ActorId });
        var emptyAreaV1 = await h.UploadAsync("empty", "Khu trống", CreateMapPackage(4, 4, 1m, "empty-v1"), createFirstVersion: true);
        Assert.Equal((1, "empty", MapVersionSources.Upload), (emptyAreaV1.VersionNumber, emptyAreaV1.AreaKey, emptyAreaV1.Source));
        Assert.Single(h.Repository.Versions, version => version.AreaKey == "empty");
    }

    [Fact]
    public async Task CreateFirstVersion_refuses_existing_history_and_invalid_package_without_orphan_area()
    {
        var h = new Harness();
        var v1 = await h.UploadAsync("has-map", "Đã có map", MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "v1"), "has-map", 1));
        h.Repository.Versions.Single(version => version.Id == v1.Id).RetiredAt = DateTimeOffset.UtcNow;
        var external = CreateMapPackage(4, 4, 1m, "external-v1");

        var history = await Assert.ThrowsAsync<ConflictException>(() => h.UploadAsync("has-map", "Đã có map", external, createFirstVersion: true));
        Assert.Equal(CreateMapVersionCommandHandler.AreaAlreadyHasVersionsCode, history.Code);
        Assert.Single(h.Repository.Versions, version => version.AreaKey == "has-map");

        var invalid = await Assert.ThrowsAsync<ValidationException>(() => h.UploadAsync("bad-package", "Gói lỗi", [1, 2, 3], createFirstVersion: true));
        Assert.NotNull(invalid);
        Assert.DoesNotContain(h.Repository.Areas, area => area.AreaKey == "bad-package");
        Assert.DoesNotContain(h.Repository.Versions, version => version.AreaKey == "bad-package");
    }

    [Fact]
    public async Task Upload_checks_dimension_resolution_and_origin_mismatch_unless_confirmed()
    {
        var h = new Harness();
        // 100x100 at 0.05m/cell (5m x 5m)
        await h.UploadAsync("hall", "Hội trường", MapPackageStamp.Stamp(CreateMapPackage(100, 100, 0.05m, "v1"), "hall", 1));

        // >10% size diff (111 vs 100) -> PACKAGE_DIMENSION_MISMATCH
        var bigDiff = MapPackageStamp.Stamp(CreateMapPackage(111, 100, 0.05m, "big"), "hall", 1);
        var sizeEx = await Assert.ThrowsAsync<ConflictException>(() => h.UploadAsync("hall", "Hội trường", bigDiff));
        Assert.Equal(CreateMapVersionCommandHandler.PackageDimensionMismatchCode, sizeEx.Code);

        // Different resolution -> PACKAGE_DIMENSION_MISMATCH
        var diffRes = MapPackageStamp.Stamp(CreateMapPackage(100, 100, 0.1m, "res"), "hall", 1);
        var resEx = await Assert.ThrowsAsync<ConflictException>(() => h.UploadAsync("hall", "Hội trường", diffRes));
        Assert.Equal(CreateMapVersionCommandHandler.PackageDimensionMismatchCode, resEx.Code);

        // <=10% size diff (110 vs 100) -> passes without confirm
        var smallDiff = MapPackageStamp.Stamp(CreateMapPackage(110, 100, 0.05m, "small"), "hall", 1);
        var v2 = await h.UploadAsync("hall", "Hội trường", smallDiff);
        Assert.Equal(2, v2.VersionNumber);

        // ConfirmDimensionMismatch = true -> >10% diff passes
        var v3 = await h.UploadAsync("hall", "Hội trường",
            MapPackageStamp.Stamp(CreateMapPackage(200, 200, 0.05m, "confirmed"), "hall", 2),
            confirmDimensionMismatch: true);
        Assert.Equal(3, v3.VersionNumber);
    }

    [Fact]
    public async Task Stored_package_is_stripped_of_campustour_tags_and_source_version_comes_from_stamp()
    {
        var h = new Harness();
        var v1 = await h.UploadAsync("lib", "Thư viện", MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "v1"), "lib", 1));
        var v2 = await h.UploadAsync("lib", "Thư viện", MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "v2"), "lib", 1));
        Assert.Equal(1, v2.SourceVersionNumber);

        // Upload a package stamped from v1 when v2 already exists -> v3 should record SourceVersionNumber == 1.
        var v3 = await h.UploadAsync("lib", "Thư viện", MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "v3"), "lib", 1));
        Assert.Equal((3, v1.Id, 1), (v3.VersionNumber, v3.SourceMapVersionId, v3.SourceVersionNumber));

        var stored = h.Repository.Versions.Single(v => v.Id == v3.Id);
        var extracted = MapPackageStamp.ExtractAndStrip(stored.PackageBytes);
        Assert.Null(extracted.AreaKey);
        Assert.Null(extracted.FromVersion);
        var validated = MapPackageValidator.Validate(stored.PackageBytes);
        Assert.Equal(4, validated.Metadata.ImageWidth);
    }

    [Fact]
    public async Task UploadEditedMapPackage_rejects_other_area_stamp_and_strips_on_same_area()
    {
        var h = new Harness();
        var scan = new MapVersion
        {
            Id = Guid.NewGuid(),
            AreaKey = "tang-9",
            VersionNumber = 1,
            MapKey = "tang-9-v1",
            PackageFileName = "tang-9-v1.zip",
            PackageSha256 = new byte[32],
            RequestHash = new byte[32],
            PackageBytes = CreateMapPackage(4, 4, 1m, "scan"),
            ImageFileName = "map.pgm",
            ImageWidth = 4,
            ImageHeight = 4,
            Resolution = 1m,
            FrameId = "map",
            ValidationStatus = "VALID",
            Source = MapVersionSources.RobotScan,
            AreaKeyNavigation = new MapArea { AreaKey = "tang-9", DisplayName = "Tầng 9" }
        };
        h.Repository.Areas.Add(scan.AreaKeyNavigation);
        h.Repository.Versions.Add(scan);

        var fromOther = MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "other"), "other-area", 1);
        var conflict = await Assert.ThrowsAsync<ConflictException>(() => h.UploadEditedAsync(scan.Id, fromOther));
        Assert.Equal(CreateMapVersionCommandHandler.PackageFromOtherAreaCode, conflict.Code);

        var sameArea = MapPackageStamp.Stamp(CreateMapPackage(4, 4, 1m, "edited"), "tang-9", 1);
        var edited = await h.UploadEditedAsync(scan.Id, sameArea);
        Assert.Equal(2, edited.VersionNumber);
        var stored = h.Repository.Versions.Single(v => v.Id == edited.Id);
        Assert.Null(MapPackageStamp.ExtractAndStrip(stored.PackageBytes).AreaKey);
    }

    [Fact]
    public void ExtractAndStrip_validates_duplicate_and_invalid_stamp_fields()
    {
        var dupArea = PackageWithYaml("image: map.pgm\nmode: trinary\nresolution: 1\norigin: [0, 0, 0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.196\ncampustour_area: a\ncampustour_area: b\n");
        Assert.Throws<ValidationException>(() => MapPackageStamp.ExtractAndStrip(dupArea));

        var badVersion = PackageWithYaml("image: map.pgm\nmode: trinary\nresolution: 1\norigin: [0, 0, 0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.196\ncampustour_area: a\ncampustour_from_version: 0\n");
        Assert.Throws<ValidationException>(() => MapPackageStamp.ExtractAndStrip(badVersion));

        var quotedWithComment = PackageWithYaml("image: map.pgm\nmode: trinary\nresolution: 1\norigin: [0, 0, 0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.196\ncampustour_area: 'lib-1' # comment\ncampustour_from_version: \"2\"\n");
        var extracted = MapPackageStamp.ExtractAndStrip(quotedWithComment);
        Assert.Equal("lib-1", extracted.AreaKey);
        Assert.Equal(2, extracted.FromVersion);
    }

    private static byte[] PackageWithYaml(string yaml)
    {
        const string pgm = "P2\n4 4\n255\n254 254 254 254\n254 254 254 254\n254 254 254 254\n254 254 254 254\n";
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, text) in new[] { ("map.yaml", yaml), ("map.pgm", pgm) })
            {
                using var output = archive.CreateEntry(name).Open();
                output.Write(Encoding.ASCII.GetBytes(text));
            }
        }
        return stream.ToArray();
    }

    private static byte[] CreateMapPackage(int width, int height, decimal resolution, string marker)
    {
        var row = string.Join(' ', Enumerable.Repeat("254", width));
        var rows = string.Join('\n', Enumerable.Repeat(row, height));
        var pgm = $"P2\n# {marker}\n{width} {height}\n255\n{rows}\n";
        // ROS YAML is culture-invariant; current-culture formatting writes "0,05" on comma-decimal locales.
        var yaml = FormattableString.Invariant($"image: map.pgm\nmode: trinary\nresolution: {resolution}\norigin: [0, 0, 0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.196\n");
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, text) in new[] { ("map.yaml", yaml), ("map.pgm", pgm) })
            {
                var entry = archive.CreateEntry(name);
                entry.LastWriteTime = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
                using var output = entry.Open();
                output.Write(Encoding.ASCII.GetBytes(text));
            }
        }
        return stream.ToArray();
    }

    private sealed class Harness
    {
        private readonly FakeClock _clock = new();
        public FakeMapVersionRepository Repository { get; } = new();
        private readonly CreateMapVersionCommandHandler _createHandler;
        private readonly GetMapPackageQueryHandler _downloadHandler;
        private readonly UploadEditedMapPackageCommandHandler _editedHandler;

        public Harness()
        {
            var requestLock = new NoOpRequestLock();
            _createHandler = new CreateMapVersionCommandHandler(Repository, requestLock, _clock);
            _downloadHandler = new GetMapPackageQueryHandler(Repository);
            _editedHandler = new UploadEditedMapPackageCommandHandler(Repository, requestLock, _clock);
        }

        public Task<MapVersionView> UploadAsync(string areaKey, string areaName, byte[] packageBytes, bool confirmDimensionMismatch = false,
            bool createFirstVersion = false, Guid? requestId = null)
        {
            _clock.AdvanceSeconds(1);
            return _createHandler.Handle(
                new CreateMapVersionCommand(ActorId, new(areaKey, areaName, requestId ?? Guid.NewGuid(), packageBytes, confirmDimensionMismatch, createFirstVersion)),
                CancellationToken.None);
        }

        public Task<MapPackageDownload> DownloadAsync(Guid id, string? requestingRobotCode) =>
            _downloadHandler.Handle(new GetMapPackageQuery(id, requestingRobotCode), CancellationToken.None);

        public Task<MapVersionView> UploadEditedAsync(Guid sourceId, byte[] packageBytes)
        {
            _clock.AdvanceSeconds(1);
            return _editedHandler.Handle(
                new UploadEditedMapPackageCommand(ActorId, sourceId, Guid.NewGuid(), packageBytes),
                CancellationToken.None);
        }
    }

    private sealed class FakeClock : TimeProvider
    {
        private DateTimeOffset _now = new(2026, 12, 10, 8, 0, 0, TimeSpan.Zero);
        public void AdvanceSeconds(int seconds) => _now = _now.AddSeconds(seconds);
        public override DateTimeOffset GetUtcNow() => _now;
    }

    private sealed class NoOpRequestLock : IMapPoiRequestLock
    {
        public Task LockRequestAsync(Guid actorUserId, Guid requestId, string operation, CancellationToken cancellationToken) =>
            Task.CompletedTask;
    }

    private sealed class FakeMapVersionRepository : IMapVersionRepository
    {
        public List<MapArea> Areas { get; } = [];
        public List<MapVersion> Versions { get; } = [];
        public List<Robot> Robots { get; } = [];

        public Task<IReadOnlyList<MapArea>> ListAreasHoldingNamesAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<MapArea>>(Areas.ToArray());
        public Task<IReadOnlyList<MapAreaOption>> ListMapAreaOptionsAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<MapAreaOption>>([]);
        public Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken cancellationToken) =>
            Task.FromResult(Areas.SingleOrDefault(a => a.AreaKey == areaKey));
        public Task LockNewAreaNamesAsync(CancellationToken cancellationToken) => Task.CompletedTask;
        public Task<MapArea?> GetAreaAsync(string areaKey, CancellationToken cancellationToken) =>
            Task.FromResult(Areas.SingleOrDefault(a => a.AreaKey == areaKey));
        public Task<MapVersion?> FindMapUploadRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.SingleOrDefault(v => v.UploadedByUserId == actorUserId && v.UploadRequestId == requestId));
        public Task<int> GetNextMapVersionAsync(string areaKey, CancellationToken cancellationToken) =>
            Task.FromResult((Versions.Where(v => v.AreaKey == areaKey).Select(v => (int?)v.VersionNumber).Max() ?? 0) + 1);
        public Task<MapVersion?> FindLatestMapVersionAsync(string areaKey, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.Where(v => v.AreaKey == areaKey).MaxBy(v => v.VersionNumber));
        public Task<MapVersion?> FindMapVersionByNumberAsync(string areaKey, int versionNumber, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.SingleOrDefault(v => v.AreaKey == areaKey && v.VersionNumber == versionNumber));
        public Task<int?> FindVersionNumberByPackageAsync(string areaKey, byte[] packageSha256, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.Where(v => v.AreaKey == areaKey && v.PackageSha256.SequenceEqual(packageSha256)).Select(v => (int?)v.VersionNumber).SingleOrDefault());
        public Task<ActiveMapPackageMatch?> FindActiveVersionByPackageAsync(byte[] packageSha256, Guid? excludeMapVersionId, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.Where(v => v.RetiredAt is null && v.PackageSha256.SequenceEqual(packageSha256) && (excludeMapVersionId is null || v.Id != excludeMapVersionId.Value))
                .Select(v => new ActiveMapPackageMatch(v.Id, v.AreaKey, v.AreaKeyNavigation.DisplayName, v.VersionNumber))
                .FirstOrDefault());
        public Task<MapVersion?> FindMapVersionAsync(Guid id, bool includePackage, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.SingleOrDefault(v => v.Id == id));
        public Task<Robot?> FindPhysicalRobotAsync(string robotCode, CancellationToken cancellationToken) =>
            Task.FromResult(Robots.SingleOrDefault(r => r.RobotCode == robotCode));
        public void Add(MapArea area) => Areas.Add(area);
        public void Add(MapVersion mapVersion)
        {
            mapVersion.AreaKeyNavigation = Areas.Single(a => a.AreaKey == mapVersion.AreaKey);
            Versions.Add(mapVersion);
        }
        public void AddAuditLog(AuditLog auditLog) { }
        public Task<IReadOnlyList<MapVersion>> ListMapVersionsAsync(string? areaKey, int take, bool includeRetired, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksForPhysicalRobotsAsync(CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<IReadOnlyList<Robot>> ListAssignedPhysicalRobotsAsync(CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<Robot?> ReadRobotForReadinessAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<RobotMapLoad?> ReadRobotMapLoadAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<MapDeploymentCheck?> FindDeploymentRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task LockRobotDeploymentStateAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<bool> LockAndReadConnectionConfirmationAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckForRobotAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckAsync(Guid mapVersionId, Guid? robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksForMapAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task LockMapPreparationStateAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<bool> IsMapVersionRetiredAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<(bool Found, DateTimeOffset? RetiredAt)> LockMapVersionRowAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task SetMapVersionRetirementAsync(Guid mapVersionId, DateTimeOffset? retiredAt, Guid? retiredByUserId, string? reason, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<MapRetirementImpact> GetMapRetirementImpactAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public void Add(MapDeploymentCheck deploymentCheck) => throw new NotImplementedException();
    }
}
