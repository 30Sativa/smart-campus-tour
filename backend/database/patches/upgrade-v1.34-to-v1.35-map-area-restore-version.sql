-- Map area restore version (v1.35, ADR-0097 update): nullable MapAreas.ActiveVersionIdAtRetire,
-- remembering the version that was active when the whole area was retired, with trusted FK
-- FK_MapAreas_ActiveVersionIdAtRetire -> dbo.MapVersions(Id). Existing rows keep NULL (no backfill:
-- restore falls back to the newest reopenable retired version). Rerunning on v1.35 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.34', N'1.35')
        THROW 51350, 'Expected a v1.34 schema before the v1.35 map area restore version patch.', 1;

    IF @version = N'1.34'
    BEGIN
        IF COL_LENGTH(N'dbo.MapAreas', N'ActiveVersionIdAtRetire') IS NULL
            ALTER TABLE dbo.MapAreas ADD ActiveVersionIdAtRetire UNIQUEIDENTIFIER NULL;
        IF OBJECT_ID(N'dbo.FK_MapAreas_ActiveVersionIdAtRetire', N'F') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.MapAreas WITH CHECK ADD CONSTRAINT FK_MapAreas_ActiveVersionIdAtRetire FOREIGN KEY (ActiveVersionIdAtRetire) REFERENCES dbo.MapVersions(Id);';
    END;

    -- Post-checks (run on both upgraded and already-v1.35 databases).
    IF COL_LENGTH(N'dbo.MapAreas', N'ActiveVersionIdAtRetire') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.MapAreas')
            AND name=N'FK_MapAreas_ActiveVersionIdAtRetire' AND is_disabled=0 AND is_not_trusted=0)
        THROW 51351, 'The trusted v1.35 MapAreas.ActiveVersionIdAtRetire column and FK are required.', 1;

    IF @version = N'1.34'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.35';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
