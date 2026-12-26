using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourMap;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0099: the Viewer 2D map image comes from the stored package of the Tour's map version, behind the session.</summary>
public sealed class StudentTourMapTests
{
    private static readonly Guid TourId = Guid.NewGuid();
    private static readonly byte[] Pgm = Encoding.ASCII.GetBytes("P5\n2 1\n255\nþ\u0000");

    private static byte[] Package(string imageName = "floor1.pgm", byte[]? image = null)
    {
        using var output = new MemoryStream();
        using (var zip = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            using (var yaml = new StreamWriter(zip.CreateEntry("floor1.yaml").Open()))
                yaml.Write("image: floor1.pgm\nresolution: 0.05\norigin: [-1.0, -2.0, 0.0]\n");
            using var pgm = zip.CreateEntry(imageName).Open();
            pgm.Write(image ?? Pgm);
        }
        return output.ToArray();
    }

    private static GetStudentTourMapQueryHandler Handler(FakeAccess access, StudentTourMapPackage? package,
        bool enabled = true) =>
        new(access, new FakeReader(package), new FakeCodes(), new InvitationSettings(enabled, 24), TimeProvider.System);

    [Fact]
    public async Task Map_ReturnsOnlyThePgmEntry_WithTheLowercasePackageHash()
    {
        var bytes = Package();
        var sha = SHA256.HashData(bytes);
        var image = await Handler(new FakeAccess(), new StudentTourMapPackage(bytes, "floor1.pgm", sha))
            .Handle(new GetStudentTourMapQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal(Pgm, image.Pgm);
        Assert.Equal(Convert.ToHexString(sha).ToLowerInvariant(), image.Sha256);
    }

    [Fact]
    public async Task Map_WithoutARouteRevision_IsMapNotAvailable()
    {
        var error = await Assert.ThrowsAsync<NotFoundException>(() => Handler(new FakeAccess(), null)
            .Handle(new GetStudentTourMapQuery(TourId, "token"), CancellationToken.None));

        Assert.Equal("MAP_NOT_AVAILABLE", error.Code);
    }

    [Theory]
    [InlineData("other.pgm")]
    [InlineData("")]
    public async Task Map_WhosePackageLacksTheNamedImage_IsMapNotAvailable(string imageName)
    {
        var package = new StudentTourMapPackage(Package(), imageName, new byte[32]);
        var error = await Assert.ThrowsAsync<NotFoundException>(() => Handler(new FakeAccess(), package)
            .Handle(new GetStudentTourMapQuery(TourId, "token"), CancellationToken.None));

        Assert.Equal("MAP_NOT_AVAILABLE", error.Code);
    }

    [Fact]
    public async Task Map_WithAnEmptyOrBrokenPackage_IsMapNotAvailable()
    {
        foreach (var bytes in new[] { Array.Empty<byte>(), new byte[] { 1, 2, 3 } })
        {
            var error = await Assert.ThrowsAsync<NotFoundException>(() => Handler(new FakeAccess(),
                    new StudentTourMapPackage(bytes, "floor1.pgm", new byte[32]))
                .Handle(new GetStudentTourMapQuery(TourId, "token"), CancellationToken.None));
            Assert.Equal("MAP_NOT_AVAILABLE", error.Code);
        }
    }

    [Theory]
    [InlineData(null, true, true)] // no cookie
    [InlineData("token", false, true)] // invitations switched off
    [InlineData("token", true, false)] // closed, expired, revoked or another Tour's session
    public async Task Map_WithoutAValidSession_GetsTheSameRefusalAsTheView(string? token, bool enabled, bool session)
    {
        var access = new FakeAccess { Access = session ? new(Guid.NewGuid(), "SCHEDULED", "INDIVIDUAL") : null };
        var reader = new FakeReader(new StudentTourMapPackage(Package(), "floor1.pgm", new byte[32]));
        var handler = new GetStudentTourMapQueryHandler(access, reader, new FakeCodes(), new InvitationSettings(enabled, 24),
            TimeProvider.System);

        await Assert.ThrowsAsync<UnauthorizedException>(() =>
            handler.Handle(new GetStudentTourMapQuery(TourId, token), CancellationToken.None));
        Assert.Equal(0, reader.Reads); // nothing about the map is read before the session is checked
    }

    [Fact]
    public async Task Map_IsServedForASharedScreenRow_InAnyTourState()
    {
        var access = new FakeAccess { Access = new(Guid.NewGuid(), "COMPLETED", "SHARED_SCREEN") };
        var image = await Handler(access, new StudentTourMapPackage(Package(), "floor1.pgm", new byte[32]))
            .Handle(new GetStudentTourMapQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal(Pgm, image.Pgm);
    }

    private sealed class FakeReader(StudentTourMapPackage? package) : IStudentTourMapReader
    {
        public int Reads { get; private set; }

        public Task<StudentTourMapPackage?> FindMapPackageAsync(Guid tourId, CancellationToken ct)
        {
            Reads++;
            return Task.FromResult(package);
        }
    }

    private sealed class FakeAccess : IStudentAccessRepository
    {
        public StudentQuestionAccess? Access { get; set; } = new(Guid.NewGuid(), "SCHEDULED", "INDIVIDUAL");

        public Task<StudentQuestionAccess?> FindQuestionAccessAsync(Guid tourId, byte[] tokenHash, DateTimeOffset now,
            CancellationToken ct) => Task.FromResult(Access);

        public Task<Guid?> FindInvitationIdAsync(Guid tourId, byte[] codeHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Guid?> FindSessionInvitationIdAsync(Guid tourId, byte[] tokenHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Guid?> FindDeviceInvitationIdAsync(Guid tourId, byte[] deviceTokenHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Invitation?> LoadAsync(Guid invitationId, CancellationToken ct) => throw new NotSupportedException();
        public Task CloseExpiredAsync(Guid invitationId, DateTimeOffset now, CancellationToken ct) => throw new NotSupportedException();
        public void Add(BrowserSession session) => throw new NotSupportedException();
        public Task<bool> HasEnteredAsync(Guid invitationId, CancellationToken ct) => throw new NotSupportedException();
        public void AddAudit(AuditLog audit) => throw new NotSupportedException();
    }

    private sealed class FakeCodes : IInvitationCodeService
    {
        public byte[] Hash(string code) => SHA256.HashData(Encoding.UTF8.GetBytes(code));
        public InvitationCode Create(Guid invitationId, int version) => throw new NotSupportedException();
        public string Reveal(Guid invitationId, int version, byte[] protectedCode) => throw new NotSupportedException();
    }
}
