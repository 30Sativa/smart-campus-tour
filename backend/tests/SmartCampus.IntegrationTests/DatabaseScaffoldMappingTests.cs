using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence;

namespace SmartCampus.IntegrationTests;

public sealed class DatabaseScaffoldMappingTests
{
    private static readonly DbContextOptions<ApplicationDbContext> Options =
        new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseSqlServer("Server=localhost,1433;Database=SmartCampusModelTests;Trusted_Connection=True;TrustServerCertificate=True;")
            .Options;

    [Fact]
    public void Model_ContainsOnlyTablesFromCurrentSchema()
    {
        using var context = new ApplicationDbContext(Options);

        var tables = context.Model.GetEntityTypes()
            .Select(entity => entity.GetTableName())
            .OrderBy(name => name)
            .ToArray();

        Assert.Equal(
            new[]
            {
                "AuditLogs", "BranchRequests", "BrowserSessions", "GroupRegistrations",
                "Invitations", "MapAreas", "MapDeploymentChecks", "MappingSessions", "MapVersionModels", "MapVersions", "PoiImportReceipts", "PoiNarrationRequestReceipts",
                "PoiNarrationRevisions", "PoiProposalRevisions",
                "PoiCheckRuns", "PoiProposalSubmissions", "PoiProposals", "PoiVerificationRecords", "Pois", "RefreshTokens",
                "RobotCommands", "RobotLegEvidence", "RobotMapLoads", "Robots", "RouteRobotTestLegs", "RouteRobotTestRuns", "RosterEmailChangeRequests", "RosterRows", "Routes", "RouteRevisionReturns", "RouteRevisions", "RouteRevisionStops",
                "RouteRevisionSubmissions", "RouteTestRuns", "RouteStops", "RouteVariants", "TourAllowedBranches",
                "TourEvents", "TourOperatorPresence", "TourRobotReservations", "TourScheduleBlocks", "TourStopLocks", "TourStopVisits", "TourStopVotes", "Tours", "UserRoles", "Users"
            }.OrderBy(name => name),
            tables);
    }

    [Fact]
    public void Model_PreservesBinaryHashesAndConcurrencyTokens()
    {
        using var context = new ApplicationDbContext(Options);

        var tokenHash = context.Model.FindEntityType(typeof(RefreshToken))!
            .FindProperty(nameof(RefreshToken.TokenHash))!;
        var accessCodeHash = context.Model.FindEntityType(typeof(Invitation))!
            .FindProperty(nameof(Invitation.AccessCodeHash))!;
        var sessionTokenHash = context.Model.FindEntityType(typeof(BrowserSession))!
            .FindProperty(nameof(BrowserSession.SessionTokenHash))!;

        Assert.Equal(typeof(byte[]), tokenHash.ClrType);
        Assert.Equal(32, tokenHash.GetMaxLength());
        Assert.Equal(typeof(byte[]), accessCodeHash.ClrType);
        Assert.Equal(32, accessCodeHash.GetMaxLength());
        Assert.Equal(typeof(byte[]), sessionTokenHash.ClrType);
        Assert.Equal(32, sessionTokenHash.GetMaxLength());

        foreach (var entityType in new[]
                 {
                     typeof(Tour), typeof(GroupRegistration),
                     typeof(RosterRow), typeof(Invitation), typeof(BranchRequest),
                     typeof(TourAllowedBranch), typeof(Poi), typeof(RobotCommand)
                 })
        {
            var rowVersion = context.Model.FindEntityType(entityType)!
                .FindProperty("RowVersion")!;
            Assert.Equal(typeof(byte[]), rowVersion.ClrType);
            Assert.True(rowVersion.IsConcurrencyToken);
            Assert.Equal(ValueGenerated.OnAddOrUpdate, rowVersion.ValueGenerated);
        }

        // ADR-0104: telemetry rewrites a robot row every few seconds, so its rowversion is still generated but is not a
        // write condition; configuration writes compare ConfigVersion, which the database starts at 1.
        var robot = context.Model.FindEntityType(typeof(Robot))!;
        var robotRowVersion = robot.FindProperty(nameof(Robot.RowVersion))!;
        Assert.Equal(typeof(byte[]), robotRowVersion.ClrType);
        Assert.False(robotRowVersion.IsConcurrencyToken);
        Assert.Equal(ValueGenerated.OnAddOrUpdate, robotRowVersion.ValueGenerated);
        var configVersion = robot.FindProperty(nameof(Robot.ConfigVersion))!;
        Assert.False(configVersion.IsConcurrencyToken);
        Assert.Equal(1, configVersion.GetDefaultValue());
    }

    [Fact]
    public void Model_MapsVersionedPoiContentAndRouteStopSnapshotsToBoundedNullableColumns()
    {
        using var context = new ApplicationDbContext(Options);
        foreach (var (type, name, maxLength) in new[]
                 {
                     (typeof(PoiProposalRevision), nameof(PoiProposalRevision.NarrationText), 4000),
                     (typeof(PoiProposalRevision), nameof(PoiProposalRevision.FallbackVideoUrl), 2048),
                     (typeof(RouteRevisionStop), nameof(RouteRevisionStop.NarrationText), 4000),
                     (typeof(RouteRevisionStop), nameof(RouteRevisionStop.FallbackVideoUrl), 2048),
                     (typeof(User), nameof(User.AvatarUrl), 1000)
                 })
        {
            var property = context.Model.FindEntityType(type)!.FindProperty(name)!;
            Assert.Equal(typeof(string), property.ClrType);
            Assert.True(property.IsNullable);
            Assert.Equal(maxLength, property.GetMaxLength());
        }
    }

    [Fact]
    public void Model_PreservesRegistrationAndAssignmentRelationships()
    {
        using var context = new ApplicationDbContext(Options);

        AssertForeignKey<GroupRegistration, Tour>(
            context, nameof(GroupRegistration.TourId));
        AssertForeignKey<GroupRegistration, User>(
            context, nameof(GroupRegistration.RepresentativeUserId));
        AssertForeignKey<GroupRegistration, User>(
            context, nameof(GroupRegistration.ReviewedByUserId));
        AssertForeignKey<RosterRow, GroupRegistration>(
            context, nameof(RosterRow.RegistrationId));
        AssertForeignKey<Tour, Robot>(
            context, nameof(Tour.AssignedRobotId));
        AssertForeignKey<Tour, RouteStop>(
            context, nameof(Tour.CurrentRouteStopId));
        AssertForeignKey<Tour, RouteStop>(
            context, nameof(Tour.LastArrivedRouteStopId));
        AssertForeignKey<Robot, Tour>(
            context, nameof(Robot.CurrentTourId));
        AssertForeignKey<BranchRequest, RouteStop>(
            context, nameof(BranchRequest.BranchPointRouteStopId));

        var branchRequests = context.Model.FindEntityType(typeof(BranchRequest))!;
        var tourRequestRelationship = Assert.Single(branchRequests.GetForeignKeys(), foreignKey =>
            foreignKey.PrincipalEntityType.ClrType == typeof(Tour)
            && foreignKey.Properties.Select(property => property.Name)
                .SequenceEqual(new[] { nameof(BranchRequest.TourId) }));
        Assert.False(tourRequestRelationship.IsUnique);

        var browserSessions = context.Model.FindEntityType(typeof(BrowserSession))!;
        var invitationSessionRelationship = Assert.Single(browserSessions.GetForeignKeys(), foreignKey =>
            foreignKey.PrincipalEntityType.ClrType == typeof(Invitation)
            && foreignKey.Properties.Select(property => property.Name)
                .SequenceEqual(new[] { nameof(BrowserSession.InvitationId) }));
        Assert.False(invitationSessionRelationship.IsUnique);
    }

    [Fact]
    public void Model_MapsRobotCommandsAsManyPerRobotTourLegAndStop()
    {
        using var context = new ApplicationDbContext(Options);
        var commands = context.Model.FindEntityType(typeof(RobotCommand))!;

        // The filtered unique indexes (one open GoTo per robot, one GoTo per leg) must not become one-to-one navigations.
        foreach (var (principal, property) in new[]
                 {
                     (typeof(Robot), nameof(RobotCommand.RobotId)), (typeof(Tour), nameof(RobotCommand.TourId)),
                     (typeof(RouteRevisionStop), nameof(RobotCommand.RouteRevisionStopId)),
                     (typeof(RobotCommand), nameof(RobotCommand.TargetCommandId)),
                     (typeof(User), nameof(RobotCommand.IssuedByUserId)), (typeof(User), nameof(RobotCommand.ResolvedByUserId))
                 })
        {
            var foreignKey = Assert.Single(commands.GetForeignKeys(), key => key.PrincipalEntityType.ClrType == principal
                && key.Properties.Select(item => item.Name).SequenceEqual(new[] { property }));
            Assert.False(foreignKey.IsUnique, property);
        }
        Assert.Equal("decimal(10,4)", commands.FindProperty(nameof(RobotCommand.X))!.GetColumnType().Replace(" ", ""));
        Assert.Equal("decimal(9,6)", commands.FindProperty(nameof(RobotCommand.Yaw))!.GetColumnType().Replace(" ", ""));
        Assert.True(commands.FindProperty(nameof(RobotCommand.X))!.IsNullable);
        Assert.Equal(4, commands.GetIndexes().Count(index => index.IsUnique && index.GetFilter() is not null));
        AssertForeignKey<Tour, RouteRevisionStop>(context, nameof(Tour.CurrentRevisionStopId));
        AssertForeignKey<Tour, RouteRevisionStop>(context, nameof(Tour.LastArrivedRevisionStopId));
    }

    [Fact]
    public void Model_MapsRobotHostIdentityColumnsAndSelfForeignKey()
    {
        using var context = new ApplicationDbContext(Options);
        var robot = context.Model.FindEntityType(typeof(Robot))!;

        var lastHostId = robot.FindProperty(nameof(Robot.LastHostId))!;
        Assert.Equal(typeof(string), lastHostId.ClrType);
        Assert.True(lastHostId.IsNullable);
        Assert.Equal(32, lastHostId.GetMaxLength());

        var lastHostname = robot.FindProperty(nameof(Robot.LastHostname))!;
        Assert.Equal(typeof(string), lastHostname.ClrType);
        Assert.True(lastHostname.IsNullable);
        Assert.Equal(128, lastHostname.GetMaxLength());

        var hostSeenAt = robot.FindProperty(nameof(Robot.HostSeenAt))!;
        Assert.Equal(typeof(DateTimeOffset?), hostSeenAt.ClrType);
        Assert.True(hostSeenAt.IsNullable);

        var hostMovedAt = robot.FindProperty(nameof(Robot.HostMovedAt))!;
        Assert.Equal(typeof(DateTimeOffset?), hostMovedAt.ClrType);
        Assert.True(hostMovedAt.IsNullable);

        var hostMovedToRobotId = robot.FindProperty(nameof(Robot.HostMovedToRobotId))!;
        Assert.Equal(typeof(Guid?), hostMovedToRobotId.ClrType);
        Assert.True(hostMovedToRobotId.IsNullable);

        var fk = Assert.Single(robot.GetForeignKeys(), key =>
            key.PrincipalEntityType.ClrType == typeof(Robot)
            && key.Properties.Select(p => p.Name).SequenceEqual(new[] { nameof(Robot.HostMovedToRobotId) }));
        Assert.False(fk.IsUnique);

        Assert.Contains(robot.GetIndexes(), index =>
            !index.IsUnique && index.GetDatabaseName() == "IX_Robots_LastHostId" && index.GetFilter() is not null);
    }

    [Fact]
    public void Model_MapsRouteRobotTestRunsLegsAndEvidenceAsManyPerParent()
    {
        using var context = new ApplicationDbContext(Options);

        // Filtered/plain unique indexes on RobotCommandId must not become one-to-one navigations (spec: collections).
        foreach (var (dependent, principal, property) in new[]
                 {
                     (typeof(RouteRobotTestRun), typeof(RouteRevision), nameof(RouteRobotTestRun.RouteRevisionId)),
                     (typeof(RouteRobotTestRun), typeof(MapVersion), nameof(RouteRobotTestRun.MapVersionId)),
                     (typeof(RouteRobotTestRun), typeof(Robot), nameof(RouteRobotTestRun.RobotId)),
                     (typeof(RouteRobotTestRun), typeof(User), nameof(RouteRobotTestRun.StartedByUserId)),
                     (typeof(RouteRobotTestRun), typeof(RouteTestRun), nameof(RouteRobotTestRun.RouteTestRunId)),
                     (typeof(RouteRobotTestLeg), typeof(RouteRobotTestRun), nameof(RouteRobotTestLeg.RunId)),
                     (typeof(RouteRobotTestLeg), typeof(RobotCommand), nameof(RouteRobotTestLeg.RobotCommandId)),
                     (typeof(RobotLegEvidence), typeof(MapVersion), nameof(RobotLegEvidence.MapVersionId)),
                     (typeof(RobotLegEvidence), typeof(Tour), nameof(RobotLegEvidence.TourId)),
                     (typeof(RobotLegEvidence), typeof(RouteRobotTestRun), nameof(RobotLegEvidence.RouteRobotTestRunId)),
                     (typeof(RobotLegEvidence), typeof(RobotCommand), nameof(RobotLegEvidence.RobotCommandId)),
                 })
        {
            var foreignKey = Assert.Single(context.Model.FindEntityType(dependent)!.GetForeignKeys(), key =>
                key.PrincipalEntityType.ClrType == principal
                && key.Properties.Select(item => item.Name).SequenceEqual(new[] { property }));
            Assert.False(foreignKey.IsUnique, property);
        }

        var legs = context.Model.FindEntityType(typeof(RouteRobotTestLeg))!;
        Assert.Equal("decimal(10,4)", legs.FindProperty(nameof(RouteRobotTestLeg.TargetX))!.GetColumnType().Replace(" ", ""));
        Assert.Equal("decimal(9,6)", legs.FindProperty(nameof(RouteRobotTestLeg.TargetYaw))!.GetColumnType().Replace(" ", ""));
        Assert.Equal(64, legs.FindProperty(nameof(RouteRobotTestLeg.FromNode))!.GetMaxLength());
        Assert.Equal("RobotLegEvidence", context.Model.FindEntityType(typeof(RobotLegEvidence))!.GetTableName());

        var photo = context.Model.FindEntityType(typeof(PoiCheckRun))!.FindProperty(nameof(PoiCheckRun.PhotoRef))!;
        Assert.True(photo.IsNullable);
        Assert.Equal(500, photo.GetMaxLength());
        var method = context.Model.FindEntityType(typeof(RouteTestRun))!.FindProperty(nameof(RouteTestRun.VerificationMethod))!;
        Assert.True(method.IsNullable);
        Assert.Equal(20, method.GetMaxLength());
        Assert.False(method.IsUnicode());
    }

    private static void AssertForeignKey<TDependent, TPrincipal>(
        ApplicationDbContext context,
        string propertyName)
    {
        var entityType = context.Model.FindEntityType(typeof(TDependent))!;
        Assert.Contains(entityType.GetForeignKeys(), foreignKey =>
            foreignKey.PrincipalEntityType.ClrType == typeof(TPrincipal)
            && foreignKey.Properties.Select(property => property.Name)
                .SequenceEqual(new[] { propertyName }));
    }
}
