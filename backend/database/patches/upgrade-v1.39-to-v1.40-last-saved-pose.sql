-- ADR-0100 (17/12/2026 update): the robot's last map pose saved while navigation ran, offered back after a restart.
-- Existing robots remain NULL; the bridge reports it again on its next telemetry with nav running.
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
    IF ISNULL(@version, N'') NOT IN (N'1.39', N'1.40')
        THROW 51400, 'Expected a v1.39 schema before the v1.40 last saved pose patch.', 1;

    IF @version = N'1.39' AND COL_LENGTH(N'dbo.Robots', N'LastSavedPoseJson') IS NULL
        ALTER TABLE dbo.Robots ADD LastSavedPoseJson NVARCHAR(400) NULL;
    IF @version = N'1.39' AND COL_LENGTH(N'dbo.Robots', N'LastSavedPoseAt') IS NULL
        ALTER TABLE dbo.Robots ADD LastSavedPoseAt DATETIMEOFFSET(3) NULL;

    IF COL_LENGTH(N'dbo.Robots', N'LastSavedPoseJson') IS NULL OR COL_LENGTH(N'dbo.Robots', N'LastSavedPoseAt') IS NULL
        THROW 51401, 'The LastSavedPoseJson and LastSavedPoseAt columns are required.', 1;

    IF @version = N'1.39'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.40';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
