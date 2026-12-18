-- ADR-0098 (18/12/2026 update): a route robot test continues past a light leg failure and stops the run only on a
-- heavy failure. dbo.RouteRobotTestRuns.Status also allows 'Aborted' (old values stay valid for existing rows), the run
-- records why it was stopped in AbortReason, and each leg records its own FailureCode.
-- Existing rows keep NULL (no backfill). Rerunning on v1.41 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.40', N'1.41')
        THROW 51410, 'Expected a v1.40 schema before the v1.41 route test continue patch.', 1;

    IF @version = N'1.40'
    BEGIN
        -- 1. dbo.RouteRobotTestRuns.Status also allows 'Aborted' (every existing row satisfies the old, stricter CHECK).
        IF OBJECT_ID(N'dbo.CK_RouteRobotTestRuns_Status', N'C') IS NOT NULL
            ALTER TABLE dbo.RouteRobotTestRuns DROP CONSTRAINT CK_RouteRobotTestRuns_Status;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RouteRobotTestRuns WITH CHECK ADD CONSTRAINT CK_RouteRobotTestRuns_Status CHECK (Status IN (''Queued'',''Running'',''Passed'',''Failed'',''Aborted'',''Cancelled'',''TimedOut''));';

        -- 2. dbo.RouteRobotTestRuns.AbortReason
        IF COL_LENGTH(N'dbo.RouteRobotTestRuns', N'AbortReason') IS NULL
            ALTER TABLE dbo.RouteRobotTestRuns ADD AbortReason NVARCHAR(20) NULL;
        IF OBJECT_ID(N'dbo.CK_RouteRobotTestRuns_AbortReason', N'C') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.RouteRobotTestRuns WITH CHECK ADD CONSTRAINT CK_RouteRobotTestRuns_AbortReason CHECK (AbortReason IS NULL OR AbortReason IN (''TIMEOUT'',''DISCONNECTED'',''CANCELLED'',''ESTOP''));';

        -- 3. dbo.RouteRobotTestLegs.FailureCode
        IF COL_LENGTH(N'dbo.RouteRobotTestLegs', N'FailureCode') IS NULL
            ALTER TABLE dbo.RouteRobotTestLegs ADD FailureCode NVARCHAR(100) NULL;
    END

    IF COL_LENGTH(N'dbo.RouteRobotTestRuns', N'AbortReason') IS NULL
       OR COL_LENGTH(N'dbo.RouteRobotTestLegs', N'FailureCode') IS NULL
       OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
            AND name=N'CK_RouteRobotTestRuns_Status' AND is_disabled=0 AND is_not_trusted=0
            AND definition LIKE N'%''Aborted''%')
       OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
            AND name=N'CK_RouteRobotTestRuns_AbortReason' AND is_disabled=0 AND is_not_trusted=0)
        THROW 51411, 'The v1.41 route test AbortReason, leg FailureCode and Aborted status CHECK are required.', 1;

    IF @version = N'1.40'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.41';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
