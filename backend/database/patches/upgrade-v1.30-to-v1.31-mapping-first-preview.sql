-- Mapping first preview (v1.31, ADR-0092 update): nullable MappingSessions.FirstPreviewAt, the server time of the
-- first accepted preview frame, with CK_MappingSessions_FirstPreview. Existing sessions keep NULL (no backfill:
-- the first frame time was never stored). Rerunning on v1.31 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.30', N'1.31')
        THROW 51310, 'Expected a v1.30 schema before the v1.31 mapping first preview patch.', 1;

    IF @version = N'1.30'
    BEGIN
        IF COL_LENGTH(N'dbo.MappingSessions', N'FirstPreviewAt') IS NULL
            ALTER TABLE dbo.MappingSessions ADD FirstPreviewAt DATETIMEOFFSET(3) NULL;
        IF OBJECT_ID(N'dbo.CK_MappingSessions_FirstPreview', N'C') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.MappingSessions WITH CHECK ADD CONSTRAINT CK_MappingSessions_FirstPreview CHECK (FirstPreviewAt IS NULL OR LastPreviewAt IS NOT NULL);';
    END;

    -- Post-checks (run on both upgraded and already-v1.31 databases).
    IF COL_LENGTH(N'dbo.MappingSessions', N'FirstPreviewAt') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MappingSessions')
            AND name=N'CK_MappingSessions_FirstPreview' AND is_disabled=0 AND is_not_trusted=0)
        THROW 51311, 'The trusted v1.31 MappingSessions.FirstPreviewAt column and CHECK are required.', 1;

    IF @version = N'1.30'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.31';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
