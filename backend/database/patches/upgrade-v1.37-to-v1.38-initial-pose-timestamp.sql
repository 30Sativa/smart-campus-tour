-- ADR-0100: persist when AMCL confirms the most recent web initial-pose request.
-- Existing robots remain NULL; command audit rows retain requester, requested pose and enqueue time.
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
    IF ISNULL(@version, N'') NOT IN (N'1.37', N'1.38')
        THROW 51380, 'Expected a v1.37 schema before the v1.38 initial-pose timestamp patch.', 1;

    IF @version = N'1.37' AND COL_LENGTH(N'dbo.Robots', N'LastInitialPoseAt') IS NULL
        ALTER TABLE dbo.Robots ADD LastInitialPoseAt DATETIMEOFFSET(3) NULL;

    IF COL_LENGTH(N'dbo.Robots', N'LastInitialPoseAt') IS NULL
        THROW 51381, 'The LastInitialPoseAt column is required.', 1;

    IF @version = N'1.37'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.38';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
