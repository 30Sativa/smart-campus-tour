using System.Reflection;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.MapPoi.Commands.RemoveMapVersionModel;
using SmartCampus.Application.Features.MapPoi.Commands.SaveMapVersionModel;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapModelUpload;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0100: an uploaded 3D model per map version, its Cloudinary upload and its similarity fit.</summary>
public sealed class MapVersionModelTests
{
    private static readonly DateTimeOffset Now = DateTimeOffset.FromUnixTimeSeconds(1_794_900_000);
    private static readonly Guid Actor = Guid.Parse("0b4f1c6e-9a37-4d1e-8f52-3c7a9e2d1b40");
    private static readonly Guid VersionId = Guid.Parse("5d2e8a91-7c43-4b6f-a1d0-9e8f7c6b5a43");
    private static readonly string Sha = new('a', 64);
    private static CloudinarySettings Settings() => new("demo-cloud", "123456789012345", "test-secret");
    private static string Url() => MapVersionModels.StoredUrl("demo-cloud", MapVersionModels.PublicIdFor(Guid.NewGuid()));

    // A model drawn 0.4 rad turned, 1.05 times larger and shifted from the scan.
    private static MapModelLandmark Pair(double x, double y, double theta = 0.4, double s = 1.05, double x0 = 3, double y0 = -2)
    {
        var planX = s * (Math.Cos(theta) * x - Math.Sin(theta) * y) + x0;
        var planY = s * (Math.Sin(theta) * x + Math.Cos(theta) * y) + y0;
        return new MapModelLandmark(x, y, planX, -planY);
    }

    [Fact]
    public void Solve_RecoversTheRotationScaleAndShift_WithZeroResidual()
    {
        var fit = MapModelFit.Solve([Pair(0, 0), Pair(10, 0), Pair(10, 6), Pair(0, 6)]);

        Assert.Equal(0.4, fit.Theta, 9);
        Assert.Equal(1.05, fit.Scale, 9);
        Assert.Equal(3, fit.X0, 9);
        Assert.Equal(-2, fit.Y0, 9);
        Assert.Equal(0, fit.MedianResidualMeters!.Value, 9);
        Assert.Equal(0, fit.MaxResidualMeters!.Value, 9);
    }

    [Fact]
    public void Solve_ReportsTheMedianAndWorstResidualOfAnOffPair()
    {
        var pairs = new[] { (0, 0), (10, 0), (10, 6), (0, 6), (5, 0), (5, 6), (0, 3), (10, 3), (5, 3), (2, 2) }
            .Select(point => Pair(point.Item1, point.Item2)).ToArray();
        pairs[2] = pairs[2] with { ModelX = pairs[2].ModelX + 1 };

        var fit = MapModelFit.Solve(pairs);

        Assert.InRange(fit.MaxResidualMeters!.Value, 0.5, 1);
        Assert.InRange(fit.MedianResidualMeters!.Value, 0, 0.25);
    }

    [Fact]
    public void Solve_OfAModelBuiltOnTheScan_IsTheIdentity()
    {
        var fit = MapModelFit.Solve([Pair(0, 0, 0, 1, 0, 0), Pair(5, 1, 0, 1, 0, 0), Pair(2, 4, 0, 1, 0, 0)]);

        Assert.Equal(0, fit.Theta, 9);
        Assert.Equal(1, fit.Scale, 9);
        Assert.Equal(0, fit.X0, 9);
        Assert.Equal(0, fit.Y0, 9);
    }

    public static TheoryData<MapModelLandmark[]> InvalidLandmarks => new()
    {
        { [Pair(0, 0), Pair(1, 0)] }, // too few
        { Enumerable.Range(0, 13).Select(i => Pair(i, i % 3)).ToArray() }, // too many
        { [Pair(0, 0), Pair(5, 0), Pair(10, 0.01)] }, // nearly one line
        { [Pair(0, 0, s: 0.3), Pair(10, 0, s: 0.3), Pair(0, 6, s: 0.3)] }, // model in another unit
        { [Pair(0, 0, s: 3), Pair(10, 0, s: 3), Pair(0, 6, s: 3)] },
        { [Pair(0, 0), Pair(10, 0), new MapModelLandmark(0, 6, double.NaN, 1)] },
        { [Pair(0, 0), Pair(10, 0), new MapModelLandmark(20_000, 6, 1, 1)] },
    };

    [Theory]
    [MemberData(nameof(InvalidLandmarks))]
    public void Solve_RefusesLandmarksItCannotTrust(MapModelLandmark[] landmarks)
    {
        var error = Assert.Throws<ValidationException>(() => MapModelFit.Solve(landmarks));
        Assert.Equal(MapModelCodes.LandmarksInvalid, Assert.Single(error.Errors).ErrorCode);
    }

    [Theory]
    [InlineData("https://res.cloudinary.com/demo-cloud/image/upload/smartcampus/map-models/0123456789abcdef0123456789abcdef", true)]
    [InlineData("https://res.cloudinary.com/other-cloud/image/upload/smartcampus/map-models/0123456789abcdef0123456789abcdef", false)]
    [InlineData("http://res.cloudinary.com/demo-cloud/image/upload/smartcampus/map-models/0123456789abcdef0123456789abcdef", false)]
    [InlineData("https://res.cloudinary.com/demo-cloud/image/upload/smartcampus/avatars/0123456789abcdef0123456789abcdef", false)]
    [InlineData("https://res.cloudinary.com/demo-cloud/image/upload/smartcampus/map-models/0123456789abcdef0123456789abcdef.glb", false)]
    [InlineData("https://example.com/smartcampus/map-models/0123456789abcdef0123456789abcdef", false)]
    [InlineData(null, false)]
    public void IsStoredUrl_AcceptsOnlyThisCloudsModelFolder(string? url, bool expected) =>
        Assert.Equal(expected, MapVersionModels.IsStoredUrl("demo-cloud", url));

    [Fact]
    public async Task Ticket_SignsAGlbOnlyUploadUnderTheModelFolder()
    {
        var ticket = await new GetMapModelUploadQueryHandler(new FakeMaps().Repository, Settings(), new FixedClock(Now))
            .Handle(new GetMapModelUploadQuery(VersionId), default);

        Assert.Equal("https://api.cloudinary.com/v1_1/demo-cloud/image/upload", ticket.UploadUrl);
        Assert.Equal("glb", ticket.Fields["allowed_formats"]);
        Assert.StartsWith(MapVersionModels.Folder, ticket.Fields["public_id"]);
        Assert.Equal("1794900000", ticket.Fields["timestamp"]);
        Assert.True(MapVersionModels.IsStoredUrl("demo-cloud", ticket.StoredUrl));
        Assert.Equal(MapVersionModels.MaxBytes, ticket.MaxBytes);
        Assert.Equal(MapVersionModels.BudgetBytes, ticket.BudgetBytes);
        Assert.DoesNotContain(ticket.Fields.Values, value => value.Contains("test-secret", StringComparison.Ordinal));
        var signed = ticket.Fields.Where(pair => pair.Key is not ("api_key" or "signature")).ToDictionary(pair => pair.Key, pair => pair.Value);
        Assert.Equal(FallbackVideoAssets.UploadSignature(signed, "test-secret"), ticket.Fields["signature"]);
    }

    [Fact]
    public async Task Ticket_RefusesAMissingOrRetiredVersion_AndNeedsCloudinary()
    {
        await Assert.ThrowsAsync<NotFoundException>(() => new GetMapModelUploadQueryHandler(
            new FakeMaps { Exists = false }.Repository, Settings(), new FixedClock(Now)).Handle(new GetMapModelUploadQuery(VersionId), default));
        var retired = await Assert.ThrowsAsync<ConflictException>(() => new GetMapModelUploadQueryHandler(
            new FakeMaps { RetiredAt = Now }.Repository, Settings(), new FixedClock(Now)).Handle(new GetMapModelUploadQuery(VersionId), default));
        Assert.Equal(MapRetirement.RetiredCode, retired.Code);
        var unavailable = await Assert.ThrowsAsync<ServiceUnavailableException>(() => new GetMapModelUploadQueryHandler(
            new FakeMaps().Repository, new CloudinarySettings(), new FixedClock(Now)).Handle(new GetMapModelUploadQuery(VersionId), default));
        Assert.Equal(MapModelCodes.UploadUnavailable, unavailable.Code);
    }

    private static SaveMapVersionModelCommandHandler SaveHandler(FakeMaps maps, FakeModels models, CloudinarySettings? settings = null) =>
        new(maps.Repository, models, settings ?? Settings(), new FixedClock(Now));

    private static SaveMapVersionModelRequest Identity(string url, Guid? requestId = null) =>
        new(requestId ?? Guid.NewGuid(), url, Sha, 2048, MapVersionModels.Identity, null);

    [Fact]
    public async Task Save_StoresTheFit_UnderTheLock_AndAudits()
    {
        var maps = new FakeMaps();
        var models = new FakeModels();
        var request = new SaveMapVersionModelRequest(Guid.NewGuid(), Url(), Sha, 2048, MapVersionModels.Landmarks,
            [Pair(0, 0), Pair(10, 0), Pair(10, 6), Pair(0, 6)]);

        var view = await SaveHandler(maps, models).Handle(new SaveMapVersionModelCommand(Actor, VersionId, request), default);

        Assert.Equal(["prep", "row"], maps.Locks);
        var saved = Assert.Single(models.Rows);
        Assert.Equal(1.05, saved.Scale, 9);
        Assert.Equal(1.05, view.Scale, 9);
        Assert.Equal(Sha, view.Sha256);
        Assert.Equal(4, view.Landmarks!.Count);
        Assert.Equal(Actor, saved.UploadedByUserId);
        Assert.Equal(request.RequestId, saved.UploadRequestId);
        var audit = Assert.Single(models.Audits);
        Assert.Equal(MapModelCodes.SavedAudit, audit.Action);
        Assert.Equal("SAVED", audit.ResultCode);
    }

    [Fact]
    public async Task Save_OverAnActiveModel_RemovesItFirst_AndAuditsAReplacement()
    {
        var models = new FakeModels();
        var handler = SaveHandler(new FakeMaps(), models);
        await handler.Handle(new SaveMapVersionModelCommand(Actor, VersionId, Identity(Url())), default);

        var second = await handler.Handle(new SaveMapVersionModelCommand(Actor, VersionId, Identity(Url())), default);

        Assert.Equal(2, models.Rows.Count);
        Assert.Equal(second.Id, Assert.Single(models.Rows, row => row.RemovedAt is null).Id);
        Assert.Equal("REPLACED", models.Audits[^1].ResultCode);
    }

    [Fact]
    public async Task Save_ReplaysTheSameRequest_AndRefusesItWithOtherContent()
    {
        var models = new FakeModels();
        var handler = SaveHandler(new FakeMaps(), models);
        var request = Identity(Url());
        var first = await handler.Handle(new SaveMapVersionModelCommand(Actor, VersionId, request), default);

        var replay = await handler.Handle(new SaveMapVersionModelCommand(Actor, VersionId, request), default);
        var conflict = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new SaveMapVersionModelCommand(Actor, VersionId, request with { SizeBytes = 4096 }), default));

        Assert.Equal(first.Id, replay.Id);
        Assert.Single(models.Rows);
        Assert.Equal("IDEMPOTENCY_CONFLICT", conflict.Code);
    }

    [Fact]
    public async Task Save_KeepsTheZOffset_WithEitherFit_AndAReplayWithAnotherZIsAConflict()
    {
        var models = new FakeModels();
        var handler = SaveHandler(new FakeMaps(), models);
        var identity = Identity(Url()) with { Z0 = 1.25 };

        var view = await handler.Handle(new SaveMapVersionModelCommand(Actor, VersionId, identity), default);
        var landmarks = await handler.Handle(new SaveMapVersionModelCommand(Actor, VersionId, new SaveMapVersionModelRequest(
            Guid.NewGuid(), Url(), Sha, 2048, MapVersionModels.Landmarks, [Pair(0, 0), Pair(10, 0), Pair(10, 6), Pair(0, 6)], -0.4)), default);
        var conflict = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new SaveMapVersionModelCommand(Actor, VersionId, identity with { Z0 = 0 }), default));

        Assert.Equal(1.25, view.Z0);
        Assert.Equal(1.25, models.Rows[0].Z0);
        Assert.Equal(-0.4, landmarks.Z0);
        Assert.Equal(-0.4, MapVersionModels.ToView(models.Rows[1]).Z0);
        Assert.Contains("\"z0\":-0.4", models.Audits[^1].DataJson);
        Assert.Equal("IDEMPOTENCY_CONFLICT", conflict.Code);
        Assert.Equal(0, Identity(Url()).Z0); // an older client that sends no z0 keeps the scan on the floor
    }

    [Fact]
    public async Task Save_RefusesAForeignUrl_ARetiredVersion_AndAMissingCloudinary()
    {
        var foreign = await Assert.ThrowsAsync<ValidationException>(() => SaveHandler(new FakeMaps(), new FakeModels())
            .Handle(new SaveMapVersionModelCommand(Actor, VersionId, Identity("https://example.com/model.glb")), default));
        Assert.Equal(MapModelCodes.UrlInvalid, Assert.Single(foreign.Errors).ErrorCode);

        var retired = await Assert.ThrowsAsync<ConflictException>(() => SaveHandler(new FakeMaps { RetiredAt = Now }, new FakeModels())
            .Handle(new SaveMapVersionModelCommand(Actor, VersionId, Identity(Url())), default));
        Assert.Equal(MapRetirement.RetiredCode, retired.Code);

        await Assert.ThrowsAsync<NotFoundException>(() => SaveHandler(new FakeMaps { Exists = false }, new FakeModels())
            .Handle(new SaveMapVersionModelCommand(Actor, VersionId, Identity(Url())), default));

        var unavailable = await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            SaveHandler(new FakeMaps(), new FakeModels(), new CloudinarySettings())
                .Handle(new SaveMapVersionModelCommand(Actor, VersionId, Identity(Url())), default));
        Assert.Equal(MapModelCodes.UploadUnavailable, unavailable.Code);
    }

    [Fact]
    public void Validator_ChecksHashSizeAndFitShape()
    {
        var validator = new SaveMapVersionModelCommandValidator();
        SaveMapVersionModelCommand Command(SaveMapVersionModelRequest request) => new(Actor, VersionId, request);

        Assert.True(validator.Validate(Command(Identity(Url()))).IsValid);
        Assert.False(validator.Validate(Command(Identity(Url()) with { Sha256 = "xyz" })).IsValid);
        Assert.False(validator.Validate(Command(Identity(Url()) with { SizeBytes = MapVersionModels.MaxBytes + 1 })).IsValid);
        Assert.False(validator.Validate(Command(Identity(Url()) with { FitMethod = "AFFINE" })).IsValid);
        Assert.False(validator.Validate(Command(Identity(Url()) with { Landmarks = [Pair(0, 0)] })).IsValid);
        Assert.False(validator.Validate(Command(Identity(Url()) with { FitMethod = MapVersionModels.Landmarks })).IsValid);
        Assert.True(validator.Validate(Command(Identity(Url()) with { Z0 = -MapVersionModels.MaxZ0Meters })).IsValid);
        Assert.False(validator.Validate(Command(Identity(Url()) with { Z0 = MapVersionModels.MaxZ0Meters + 0.1 })).IsValid);
        Assert.False(validator.Validate(Command(Identity(Url()) with { Z0 = double.NaN })).IsValid);
    }

    [Fact]
    public async Task Remove_StampsTheActiveModel_EvenOnARetiredVersion_AndIsANoOpWithoutOne()
    {
        var models = new FakeModels();
        await SaveHandler(new FakeMaps(), models).Handle(new SaveMapVersionModelCommand(Actor, VersionId, Identity(Url())), default);
        var remover = new RemoveMapVersionModelCommandHandler(new FakeMaps { RetiredAt = Now }.Repository, models, new FixedClock(Now));

        var removed = await remover.Handle(new RemoveMapVersionModelCommand(Actor, VersionId), default);
        var again = await remover.Handle(new RemoveMapVersionModelCommand(Actor, VersionId), default);

        Assert.True(removed.Removed);
        Assert.False(again.Removed);
        Assert.Equal(Actor, Assert.Single(models.Rows).RemovedByUserId);
        Assert.Equal(MapModelCodes.RemovedAudit, models.Audits[^1].Action);
        Assert.Equal(2, models.Audits.Count);
        await Assert.ThrowsAsync<NotFoundException>(() => new RemoveMapVersionModelCommandHandler(
            new FakeMaps { Exists = false }.Repository, models, new FixedClock(Now)).Handle(new RemoveMapVersionModelCommand(Actor, VersionId), default));
    }

    private sealed class FakeMaps
    {
        public bool Exists { get; init; } = true;
        public DateTimeOffset? RetiredAt { get; init; }
        public List<string> Locks { get; } = [];

        public IMapVersionRepository Repository
        {
            get
            {
                var repo = DispatchProxy.Create<IMapVersionRepository, MethodProxy>();
                ((MethodProxy)(object)repo).Handler = (method, _) => method.Name switch
                {
                    nameof(IMapVersionRepository.FindMapVersionAsync) => Task.FromResult<MapVersion?>(
                        Exists ? new MapVersion { Id = VersionId, RetiredAt = RetiredAt } : null),
                    nameof(IMapVersionRepository.LockMapPreparationStateAsync) => Lock("prep"),
                    nameof(IMapVersionRepository.LockMapVersionRowAsync) => Row(),
                    _ => throw new NotSupportedException(method.Name),
                };
                return repo;
            }
        }

        private Task Lock(string name)
        {
            Locks.Add(name);
            return Task.CompletedTask;
        }

        private Task<(bool, DateTimeOffset?)> Row()
        {
            Locks.Add("row");
            return Task.FromResult<(bool, DateTimeOffset?)>((Exists, RetiredAt));
        }
    }

    private sealed class FakeModels : IMapVersionModelRepository
    {
        public List<MapVersionModel> Rows { get; } = [];
        public List<AuditLog> Audits { get; } = [];

        public Task<MapVersionModel?> FindByRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
            Task.FromResult(Rows.SingleOrDefault(row => row.UploadedByUserId == actorUserId && row.UploadRequestId == requestId));

        public Task<IReadOnlyDictionary<Guid, MapVersionModel>> ListActiveAsync(IReadOnlyCollection<Guid> mapVersionIds,
            CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyDictionary<Guid, MapVersionModel>>(Rows
                .Where(row => row.RemovedAt is null && mapVersionIds.Contains(row.MapVersionId))
                .ToDictionary(row => row.MapVersionId));

        public Task<int> MarkActiveRemovedAsync(Guid mapVersionId, Guid actorUserId, DateTimeOffset removedAt, CancellationToken cancellationToken)
        {
            var active = Rows.Where(row => row.MapVersionId == mapVersionId && row.RemovedAt is null).ToList();
            foreach (var row in active)
            {
                row.RemovedAt = removedAt;
                row.RemovedByUserId = actorUserId;
            }
            return Task.FromResult(active.Count);
        }

        public void Add(MapVersionModel model) => Rows.Add(model);

        public void AddAuditLog(AuditLog auditLog) => Audits.Add(auditLog);
    }

    private class MethodProxy : DispatchProxy
    {
        public Func<MethodInfo, object?[], object?> Handler { get; set; } = (_, _) => null;
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => Handler(targetMethod!, args ?? []);
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
