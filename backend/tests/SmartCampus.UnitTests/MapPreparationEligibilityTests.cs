using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapVersion;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapVersions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class MapPreparationEligibilityTests
{
    private static readonly byte[] Checksum = Enumerable.Repeat((byte)0x2a, 32).ToArray();
    private static readonly MapVersion Version = new() { Id = Guid.NewGuid(), PackageSha256 = Checksum };

    [Fact]
    public void Valid_upload_without_check_is_not_eligible()
    {
        var result = MapPreparationEligibility.Calculate(Version, []);

        Assert.False(result.CanUseForPoiPreparation);
        Assert.Equal("PENDING", result.TechnicalCheckStatus);
        Assert.Equal("TECHNICAL_CHECK_PENDING", result.BlockReasonCode);
    }

    [Fact]
    public void Failed_check_does_not_make_version_eligible()
    {
        var result = MapPreparationEligibility.Calculate(Version, [Check("robot-1", "PHYSICAL", passed: false, at: 1)]);

        Assert.False(result.CanUseForPoiPreparation);
        Assert.Equal("FAILED", result.TechnicalCheckStatus);
    }

    [Fact]
    public void Matching_physical_pass_makes_only_this_version_eligible()
    {
        var result = MapPreparationEligibility.Calculate(Version, [Check("robot-1", "PHYSICAL", passed: true, at: 1)]);
        var newVersion = new MapVersion { Id = Guid.NewGuid(), PackageSha256 = Checksum };
        var newVersionResult = MapPreparationEligibility.Calculate(newVersion, [Check("robot-2", "PHYSICAL", passed: true, at: 2)]);

        Assert.True(result.CanUseForPoiPreparation);
        Assert.Equal("PASSED", result.TechnicalCheckStatus);
        Assert.False(newVersionResult.CanUseForPoiPreparation);
        Assert.Equal("PENDING", newVersionResult.TechnicalCheckStatus);
    }

    [Fact]
    public void A_later_robot_deployment_to_another_map_does_not_clear_old_map_preparation_evidence()
    {
        var passOnA = Check("robot-1", "PHYSICAL", passed: true, at: 1);
        var mapB = new MapVersion { Id = Guid.NewGuid(), PackageSha256 = Checksum };
        var laterDeploymentOnB = Check("robot-1", "PHYSICAL", passed: true, at: 2);
        laterDeploymentOnB.MapVersionId = mapB.Id;

        var result = MapPreparationEligibility.Calculate(Version, [passOnA, laterDeploymentOnB]);

        Assert.True(result.CanUseForPoiPreparation);
        Assert.Equal("robot-1", result.Evidence?.Robot.RobotCode);
        Assert.Equal(DateTimeOffset.UnixEpoch.AddSeconds(1), result.Evidence?.CheckedAt);
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public void Both_localization_and_display_must_pass(bool localization, bool display)
    {
        var check = Check("robot-1", "PHYSICAL", passed: true, at: 1);
        check.LocalizationPassed = localization;
        check.DisplayPassed = display;

        Assert.False(MapPreparationEligibility.Calculate(Version, [check]).CanUseForPoiPreparation);
    }

    [Fact]
    public void Checksum_mismatch_is_not_eligibility_evidence()
    {
        var check = Check("robot-1", "PHYSICAL", passed: true, at: 1);
        check.PackageSha256 = Enumerable.Repeat((byte)0x11, 32).ToArray();

        var result = MapPreparationEligibility.Calculate(Version, [check]);

        Assert.False(result.CanUseForPoiPreparation);
        Assert.Equal("TECHNICAL_CHECK_NOT_PASSED", result.BlockReasonCode);
    }

    [Fact]
    public void Newer_failure_for_same_robot_supersedes_prior_pass()
    {
        var result = MapPreparationEligibility.Calculate(Version,
        [
            Check("robot-1", "PHYSICAL", passed: true, at: 1),
            Check("robot-1", "PHYSICAL", passed: false, at: 2)
        ]);

        Assert.False(result.CanUseForPoiPreparation);
        Assert.Equal("FAILED", result.TechnicalCheckStatus);
        Assert.Equal("robot-1", result.Evidence?.Robot.RobotCode);
        Assert.Equal(DateTimeOffset.UnixEpoch.AddSeconds(2), result.Evidence?.CheckedAt);
    }

    [Fact]
    public void Another_robot_pass_is_sufficient_and_simulated_robot_is_not()
    {
        var result = MapPreparationEligibility.Calculate(Version,
        [
            Check("sim-1", "GAZEBO", passed: true, at: 3),
            Check("robot-1", "PHYSICAL", passed: false, at: 2),
            Check("robot-2", "PHYSICAL", passed: true, at: 1)
        ]);

        Assert.True(result.CanUseForPoiPreparation);
        Assert.Equal("robot-2", result.Evidence?.Robot.RobotCode);
        Assert.Equal("robot-2", result.LatestPassedDeployment?.Robot.RobotCode);
    }

    [Fact]
    public void LatestPassedDeployment_keeps_latest_physical_pass_even_when_newer_check_failed()
    {
        var amr1Pass = Check("amr_01", "PHYSICAL", passed: true, at: 1);
        var amr1LaterFail = Check("amr_01", "PHYSICAL", passed: false, at: 3);

        var singleRobotPassThenFail = MapPreparationEligibility.Calculate(Version, [amr1Pass, amr1LaterFail]);
        Assert.False(singleRobotPassThenFail.CanUseForPoiPreparation);
        Assert.Equal("FAILED", singleRobotPassThenFail.TechnicalCheckStatus);
        Assert.Equal(amr1LaterFail.Id, singleRobotPassThenFail.LatestDeployment?.Id);
        Assert.Equal("amr_01", singleRobotPassThenFail.LatestPassedDeployment?.Robot.RobotCode);
        Assert.Equal(amr1Pass.CheckedAt, singleRobotPassThenFail.LatestPassedDeployment?.CheckedAt);
        Assert.Equal(amr1Pass.PackageSha256, singleRobotPassThenFail.LatestPassedDeployment?.PackageSha256);

        var amr2Pass = Check("amr_02", "PHYSICAL", passed: true, at: 2);
        var amr2LaterFail = Check("amr_02", "PHYSICAL", passed: false, at: 4);
        var bothPassThenBothFail = MapPreparationEligibility.Calculate(Version, [amr1Pass, amr2Pass, amr1LaterFail, amr2LaterFail]);
        Assert.False(bothPassThenBothFail.CanUseForPoiPreparation);
        Assert.Equal("FAILED", bothPassThenBothFail.TechnicalCheckStatus);
        Assert.Equal(amr2LaterFail.Id, bothPassThenBothFail.LatestDeployment?.Id);
        Assert.Equal("amr_02", bothPassThenBothFail.LatestPassedDeployment?.Robot.RobotCode);
        Assert.Equal(amr2Pass.CheckedAt, bothPassThenBothFail.LatestPassedDeployment?.CheckedAt);
    }

    [Fact]
    public void LatestPassedDeployment_is_null_when_only_failures_simulated_or_mismatched_checks_exist()
    {
        Assert.Null(MapPreparationEligibility.Calculate(Version, []).LatestPassedDeployment);
        Assert.Null(MapPreparationEligibility.Calculate(Version, [Check("amr_01", "PHYSICAL", passed: false, at: 1)]).LatestPassedDeployment);
        Assert.Null(MapPreparationEligibility.Calculate(Version, [Check("sim-1", "GAZEBO", passed: true, at: 2)]).LatestPassedDeployment);

        var mismatch = Check("amr_01", "PHYSICAL", passed: true, at: 3);
        mismatch.PackageSha256 = Enumerable.Repeat((byte)0x11, 32).ToArray();
        Assert.Null(MapPreparationEligibility.Calculate(Version, [mismatch]).LatestPassedDeployment);
    }

    [Fact]
    public async Task Map_version_queries_expose_LatestPassedDeployment_and_area_query_exposes_ActiveVersionCount()
    {
        var version = new MapVersion
        {
            Id = Version.Id,
            AreaKey = "library",
            AreaKeyNavigation = new MapArea { AreaKey = "library", DisplayName = "Library" },
            VersionNumber = 1,
            MapKey = "library-v1",
            PackageFileName = "library-v1.zip",
            PackageSha256 = Checksum.ToArray(),
            ImageFileName = "map.pgm",
            ImageWidth = 100,
            ImageHeight = 80,
            Resolution = 0.05m,
            FrameId = "map",
            ValidationStatus = "VALID",
            UploadedAt = DateTimeOffset.UnixEpoch,
        };
        var pass = Check("amr_01", "PHYSICAL", passed: true, at: 10);
        var fail = Check("amr_01", "PHYSICAL", passed: false, at: 20);
        var areaOptions = new[] { new MapAreaOption("library", "Library", 2), new MapAreaOption("empty", "Empty", 0) };
        var repo = DispatchProxy.Create<IMapVersionRepository, MethodProxy>();
        ((MethodProxy)(object)repo).Handler = (method, _) => method.Name switch
        {
            nameof(IMapVersionRepository.ListMapVersionsAsync) => Task.FromResult<IReadOnlyList<MapVersion>>([version]),
            nameof(IMapVersionRepository.FindMapVersionAsync) => Task.FromResult<MapVersion?>(version),
            nameof(IMapVersionRepository.ListDeploymentChecksForMapAsync) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([pass, fail]),
            nameof(IMapVersionRepository.ListLatestDeploymentChecksForPhysicalRobotsAsync) => Task.FromResult<IReadOnlyList<MapDeploymentCheck>>([]),
            nameof(IMapVersionRepository.ListAssignedPhysicalRobotsAsync) => Task.FromResult<IReadOnlyList<Robot>>([]),
            nameof(IMapVersionRepository.ListMapAreaOptionsAsync) => Task.FromResult<IReadOnlyList<MapAreaOption>>(areaOptions),
            _ => throw new NotSupportedException(method.Name),
        };
        var telemetry = DispatchProxy.Create<IFleetTelemetryStore, MethodProxy>();
        ((MethodProxy)(object)telemetry).Handler = (method, _) => method.Name switch
        {
            nameof(IFleetTelemetryStore.GetLatest) => Array.Empty<FleetTelemetrySnapshot>(),
            _ => throw new NotSupportedException(method.Name),
        };
        var fleetSettings = new FleetSyncSettings(TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5),
            TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5));
        var mapSettings = new MapPoiSettings(null);
        var routeRules = new RouteRuleSettings(null, null);
        var model = new MapVersionModel
        {
            Id = Guid.NewGuid(), MapVersionId = version.Id, ModelUrl = "https://res.cloudinary.com/demo/image/upload/smartcampus/map-models/abc",
            ModelSha256 = Checksum, SizeBytes = 1024, FitMethod = MapVersionModels.Identity, Theta = 0, Scale = 1,
            UploadedAt = DateTimeOffset.UnixEpoch,
        };
        var models = DispatchProxy.Create<IMapVersionModelRepository, MethodProxy>();
        ((MethodProxy)(object)models).Handler = (method, _) => method.Name switch
        {
            nameof(IMapVersionModelRepository.ListActiveAsync) =>
                Task.FromResult<IReadOnlyDictionary<Guid, MapVersionModel>>(new Dictionary<Guid, MapVersionModel> { [version.Id] = model }),
            _ => throw new NotSupportedException(method.Name),
        };

        var listed = Assert.Single(await new ListMapVersionsQueryHandler(
            repo, mapSettings, routeRules, telemetry, fleetSettings, TimeProvider.System, models)
            .Handle(new ListMapVersionsQuery(null, 10, false), CancellationToken.None));
        Assert.Equal("FAILED", listed.TechnicalCheckStatus);
        Assert.False(listed.LatestDeployment?.Passed);
        Assert.Equal("amr_01", listed.LatestPassedDeployment?.RobotCode);
        Assert.Equal(pass.RobotId, listed.LatestPassedDeployment?.RobotId);
        Assert.Empty(listed.AssignedRobots!);
        Assert.Equal(pass.CheckedAt, listed.LatestPassedDeployment?.RecordedAt);
        Assert.Equal(Convert.ToHexString(Checksum).ToLowerInvariant(), listed.LatestPassedDeployment?.PackageSha256);

        var single = await new GetMapVersionQueryHandler(
            repo, mapSettings, routeRules, telemetry, fleetSettings, TimeProvider.System, models)
            .Handle(new GetMapVersionQuery(version.Id), CancellationToken.None);
        Assert.Equal(listed.LatestPassedDeployment, single.LatestPassedDeployment);
        // ADR-0100: the active uploaded 3D model rides on both reads.
        Assert.Equal(model.ModelUrl, listed.Model?.Url);
        Assert.Equal(Convert.ToHexString(Checksum).ToLowerInvariant(), single.Model?.Sha256);
        Assert.Equal(MapVersionModels.Identity, single.Model?.FitMethod);

        var areas = await new ListMapAreasQueryHandler(repo).Handle(new ListMapAreasQuery(), CancellationToken.None);
        Assert.Equal(2, Assert.Single(areas, a => a.AreaKey == "library").ActiveVersionCount);
        Assert.Equal(0, Assert.Single(areas, a => a.AreaKey == "empty").ActiveVersionCount);
    }

    private class MethodProxy : DispatchProxy
    {
        public Func<MethodInfo, object?[], object?> Handler { get; set; } = (_, _) => null;
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => Handler(targetMethod!, args ?? []);
    }

    [Fact]
    public void AssignedRobots_lists_the_robots_assigned_to_this_version_in_code_order()
    {
        var other = Guid.NewGuid();
        Robot Assigned(string code, Guid? map) => new() { Id = Guid.NewGuid(), RobotCode = code, SourceType = "PHYSICAL", AssignedMapVersionId = map };
        var amr5 = Assigned("amr_05", Version.Id);
        var amr2 = Assigned("amr_02", Version.Id);

        var assigned = MapVersionListItem.AssignedTo(Version.Id, [amr5, Assigned("amr_03", other), amr2, Assigned("amr_04", null)]);

        Assert.Equal([new AssignedRobotView(amr2.Id, "amr_02"), new AssignedRobotView(amr5.Id, "amr_05")], assigned);
    }

    private static MapDeploymentCheck Check(string code, string source, bool passed, int at) => new()
    {
        Id = Guid.NewGuid(),
        MapVersionId = Version.Id,
        PackageSha256 = Checksum.ToArray(),
        LocalizationPassed = passed,
        DisplayPassed = passed,
        CheckedAt = DateTimeOffset.UnixEpoch.AddSeconds(at),
        RobotId = new Guid(SHA256.HashData(Encoding.UTF8.GetBytes(code)).AsSpan(0, 16)),
        Robot = new Robot { RobotCode = code, SourceType = source }
    };
}
