-- ADR-0104: dbo.Robots.ConfigVersion, the version the web compares when it changes a robot's configuration (map, key,
-- name, active state, dispatch, inspection release). Telemetry never writes it, so a robot sending Fleet Sync every
-- few seconds no longer makes the web's copy stale the way the whole-row RowVersion did. Existing robots start at 1.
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
    IF ISNULL(@version, N'') NOT IN (N'1.41', N'1.42')
        THROW 51420, 'Expected a v1.41 schema before the v1.42 robot config version patch.', 1;

    IF @version = N'1.41' AND COL_LENGTH(N'dbo.Robots', N'ConfigVersion') IS NULL
        ALTER TABLE dbo.Robots ADD ConfigVersion INT NOT NULL CONSTRAINT DF_Robots_ConfigVersion DEFAULT (1);
    IF @version = N'1.41' AND OBJECT_ID(N'dbo.CK_Robots_ConfigVersion', N'C') IS NULL
        EXEC (N'ALTER TABLE dbo.Robots ADD CONSTRAINT CK_Robots_ConfigVersion CHECK (ConfigVersion >= 1);');

    IF COL_LENGTH(N'dbo.Robots', N'ConfigVersion') IS NULL OR OBJECT_ID(N'dbo.CK_Robots_ConfigVersion', N'C') IS NULL
        THROW 51421, 'The ConfigVersion column and CK_Robots_ConfigVersion are required.', 1;

    IF @version = N'1.41'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.42';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
