-- Robot bridge version (v1.33, ADR-0096 bridge version): nullable BridgeCommit, BridgeBuild and BridgeSeenAt on
-- dbo.Robots with trusted CK_Robots_BridgeVersion. Existing robots keep NULL (no backfill: the fleet_bridge version
-- was never stored). Rerunning on v1.33 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.32', N'1.33')
        THROW 51330, 'Expected a v1.32 schema before the v1.33 robot bridge version patch.', 1;

    IF @version = N'1.32'
    BEGIN
        IF COL_LENGTH(N'dbo.Robots', N'BridgeCommit') IS NULL
            ALTER TABLE dbo.Robots ADD BridgeCommit VARCHAR(40) NULL;
        IF COL_LENGTH(N'dbo.Robots', N'BridgeBuild') IS NULL
            ALTER TABLE dbo.Robots ADD BridgeBuild INT NULL;
        IF COL_LENGTH(N'dbo.Robots', N'BridgeSeenAt') IS NULL
            ALTER TABLE dbo.Robots ADD BridgeSeenAt DATETIMEOFFSET(3) NULL;
        IF OBJECT_ID(N'dbo.CK_Robots_BridgeVersion', N'C') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.Robots WITH CHECK ADD CONSTRAINT CK_Robots_BridgeVersion CHECK ((BridgeCommit IS NULL AND BridgeBuild IS NULL AND BridgeSeenAt IS NULL) OR (BridgeCommit IS NOT NULL AND LEN(BridgeCommit) BETWEEN 7 AND 40 AND DATALENGTH(BridgeCommit) = LEN(BridgeCommit) AND BridgeCommit COLLATE Latin1_General_BIN2 NOT LIKE ''%[^0-9a-f]%'' AND (BridgeBuild IS NULL OR BridgeBuild >= 0) AND BridgeSeenAt IS NOT NULL));';
    END;

    -- Post-checks (run on both upgraded and already-v1.33 databases).
    IF COL_LENGTH(N'dbo.Robots', N'BridgeCommit') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'BridgeBuild') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'BridgeSeenAt') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots')
            AND name=N'CK_Robots_BridgeVersion' AND is_disabled=0 AND is_not_trusted=0)
        THROW 51331, 'The trusted v1.33 Robots bridge version columns and CHECK are required.', 1;

    IF @version = N'1.32'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.33';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
