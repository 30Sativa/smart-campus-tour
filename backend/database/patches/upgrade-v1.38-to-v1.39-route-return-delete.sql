-- ADR-0102: Technical Staff return a submitted route revision to Staff with a reason (RouteRevisionReturns, insert-only),
-- and a route with no Tour or a POI in no route is deleted for good through two owner-chained procedures; the runtime
-- role keeps no DELETE on the route and POI tables and gets EXECUTE on the procedures only.
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;

BEGIN TRY
    BEGIN TRANSACTION;
    DECLARE @version nvarchar(32) = (SELECT CONVERT(nvarchar(32), value)
        FROM sys.extended_properties WHERE class=0 AND name=N'CampusTourSchemaVersion');
    IF ISNULL(@version, N'') NOT IN (N'1.38', N'1.39')
        THROW 51390, 'Expected a v1.38 schema before the v1.39 route return and delete patch.', 1;

    IF @version = N'1.38' AND OBJECT_ID(N'dbo.RouteRevisionReturns', N'U') IS NULL
        EXEC(N'CREATE TABLE dbo.RouteRevisionReturns
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    RouteRevisionId          UNIQUEIDENTIFIER          NOT NULL, -- FK tới RouteRevisions.Id; phiên bản bị trả.
    ReturnedByUserId         UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id; TechnicalStaff trả lại.
    ReturnedAt               DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm trả lại, UTC.
    ReturnReason             NVARCHAR(1000)            NOT NULL, -- Lý do cho Staff, tối thiểu 10 ký tự sau khi bỏ khoảng trắng hai đầu.

    CONSTRAINT PK_RouteRevisionReturns PRIMARY KEY (Id),
    CONSTRAINT FK_RouteRevisionReturns_RouteRevisionId FOREIGN KEY (RouteRevisionId) REFERENCES dbo.RouteRevisions(Id),
    CONSTRAINT FK_RouteRevisionReturns_ReturnedByUserId FOREIGN KEY (ReturnedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT UQ_RouteRevisionReturns_Revision UNIQUE (RouteRevisionId),
    CONSTRAINT CK_RouteRevisionReturns_Reason CHECK (LEN(LTRIM(RTRIM(ReturnReason))) >= 10)
);');
    IF @version = N'1.38' AND OBJECT_ID(N'dbo.DeleteVersionedRoute', N'P') IS NULL
        EXEC(N'CREATE PROCEDURE dbo.DeleteVersionedRoute
    @RouteId UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF EXISTS (SELECT 1 FROM dbo.Tours WHERE RouteId = @RouteId OR ActiveRouteId = @RouteId
            OR RouteRevisionId IN (SELECT Id FROM dbo.RouteRevisions WHERE RouteId = @RouteId))
        OR EXISTS (SELECT 1 FROM dbo.TourEvents WHERE RouteId = @RouteId)
        OR EXISTS (SELECT 1 FROM dbo.RouteVariants WHERE BaseRouteId = @RouteId OR VariantRouteId = @RouteId)
        THROW 51392, ''ROUTE_HAS_TOURS: a Tour refers to this route; retire it instead.'', 1;

    DECLARE @runs TABLE (Id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY);
    INSERT @runs (Id)
    SELECT r.Id FROM dbo.RouteRobotTestRuns r
    JOIN dbo.RouteRevisions rv ON rv.Id = r.RouteRevisionId
    WHERE rv.RouteId = @RouteId;

    DELETE ev FROM dbo.RobotLegEvidence ev JOIN @runs r ON r.Id = ev.RouteRobotTestRunId;
    DELETE lg FROM dbo.RouteRobotTestLegs lg JOIN @runs r ON r.Id = lg.RunId;
    DELETE rrt FROM dbo.RouteRobotTestRuns rrt JOIN @runs r ON r.Id = rrt.Id;
    DELETE rt FROM dbo.RouteTestRuns rt
        JOIN dbo.RouteRevisions rv ON rv.Id = rt.RouteRevisionId WHERE rv.RouteId = @RouteId;
    DELETE rs FROM dbo.RouteRevisionStops rs
        JOIN dbo.RouteRevisions rv ON rv.Id = rs.RouteRevisionId WHERE rv.RouteId = @RouteId;
    DELETE sb FROM dbo.RouteRevisionSubmissions sb
        JOIN dbo.RouteRevisions rv ON rv.Id = sb.RouteRevisionId WHERE rv.RouteId = @RouteId;
    DELETE rr FROM dbo.RouteRevisionReturns rr
        JOIN dbo.RouteRevisions rv ON rv.Id = rr.RouteRevisionId WHERE rv.RouteId = @RouteId;
    DELETE FROM dbo.RouteRevisions WHERE RouteId = @RouteId;
    DELETE FROM dbo.RouteStops WHERE RouteId = @RouteId;
    DELETE FROM dbo.Routes WHERE Id = @RouteId;
END;');
    IF @version = N'1.38' AND OBJECT_ID(N'dbo.DeletePoiProposal', N'P') IS NULL
        EXEC(N'CREATE PROCEDURE dbo.DeletePoiProposal
    @ProposalId UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF EXISTS (SELECT 1 FROM dbo.RouteRevisionStops rs
            JOIN dbo.PoiProposalRevisions rv ON rv.Id = rs.PoiProposalRevisionId
            WHERE rv.ProposalId = @ProposalId)
        OR EXISTS (SELECT 1 FROM dbo.RouteRevisionStops rs
            JOIN dbo.PoiNarrationRevisions nv ON nv.Id = rs.NarrationRevisionId
            WHERE nv.ProposalId = @ProposalId)
        THROW 51393, ''POI_IN_ROUTE: a route stops at this POI; retire it instead.'', 1;

    DELETE FROM dbo.PoiCheckRuns WHERE ProposalId = @ProposalId
        OR PoiRevisionId IN (SELECT Id FROM dbo.PoiProposalRevisions WHERE ProposalId = @ProposalId);
    DELETE FROM dbo.PoiImportReceipts WHERE ProposalId = @ProposalId
        OR ProposalRevisionId IN (SELECT Id FROM dbo.PoiProposalRevisions WHERE ProposalId = @ProposalId);
    DELETE nr FROM dbo.PoiNarrationRequestReceipts nr
        JOIN dbo.PoiNarrationRevisions nv ON nv.Id = nr.NarrationRevisionId WHERE nv.ProposalId = @ProposalId;
    DELETE FROM dbo.PoiNarrationRevisions WHERE ProposalId = @ProposalId;
    DELETE vr FROM dbo.PoiVerificationRecords vr
        JOIN dbo.PoiProposalRevisions rv ON rv.Id = vr.ProposalRevisionId WHERE rv.ProposalId = @ProposalId;
    DELETE sb FROM dbo.PoiProposalSubmissions sb
        JOIN dbo.PoiProposalRevisions rv ON rv.Id = sb.ProposalRevisionId WHERE rv.ProposalId = @ProposalId;
    DELETE FROM dbo.PoiProposalRevisions WHERE ProposalId = @ProposalId;
    DELETE FROM dbo.PoiProposals WHERE Id = @ProposalId;
END;');

    IF OBJECT_ID(N'dbo.RouteRevisionReturns', N'U') IS NULL
        OR OBJECT_ID(N'dbo.DeleteVersionedRoute', N'P') IS NULL
        OR OBJECT_ID(N'dbo.DeletePoiProposal', N'P') IS NULL
        THROW 51391, 'The v1.39 route return table and delete procedures are required.', 1;

    IF @version = N'1.38'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.39';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
