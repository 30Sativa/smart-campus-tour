-- Robot host identity tracking (v1.30): nullable LastHostId, LastHostname, HostSeenAt,
-- HostMovedToRobotId (self-FK to Robots.Id) and HostMovedAt on dbo.Robots, with
-- CK_Robots_HostMoved_Complete and filtered IX_Robots_LastHostId. Rerunning on v1.30 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.29', N'1.30')
        THROW 51300, 'Expected a v1.29 schema before the v1.30 robot host identity patch.', 1;

    IF @version = N'1.29'
    BEGIN
        IF COL_LENGTH(N'dbo.Robots', N'LastHostId') IS NULL
            ALTER TABLE dbo.Robots ADD LastHostId NVARCHAR(32) NULL;
        IF COL_LENGTH(N'dbo.Robots', N'LastHostname') IS NULL
            ALTER TABLE dbo.Robots ADD LastHostname NVARCHAR(128) NULL;
        IF COL_LENGTH(N'dbo.Robots', N'HostSeenAt') IS NULL
            ALTER TABLE dbo.Robots ADD HostSeenAt DATETIMEOFFSET(3) NULL;
        IF COL_LENGTH(N'dbo.Robots', N'HostMovedToRobotId') IS NULL
            ALTER TABLE dbo.Robots ADD HostMovedToRobotId UNIQUEIDENTIFIER NULL;
        IF COL_LENGTH(N'dbo.Robots', N'HostMovedAt') IS NULL
            ALTER TABLE dbo.Robots ADD HostMovedAt DATETIMEOFFSET(3) NULL;

        IF OBJECT_ID(N'dbo.FK_Robots_HostMovedToRobotId', N'F') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.Robots WITH CHECK ADD CONSTRAINT FK_Robots_HostMovedToRobotId FOREIGN KEY (HostMovedToRobotId) REFERENCES dbo.Robots(Id);';
        IF OBJECT_ID(N'dbo.CK_Robots_HostMoved_Complete', N'C') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.Robots WITH CHECK ADD CONSTRAINT CK_Robots_HostMoved_Complete CHECK ((HostMovedToRobotId IS NULL AND HostMovedAt IS NULL) OR (HostMovedToRobotId IS NOT NULL AND HostMovedAt IS NOT NULL AND HostMovedToRobotId <> Id));';
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Robots') AND name=N'IX_Robots_LastHostId')
            EXEC sys.sp_executesql N'CREATE INDEX IX_Robots_LastHostId ON dbo.Robots(LastHostId) WHERE LastHostId IS NOT NULL;';
    END;

    -- Post-checks (run on both upgraded and already-v1.30 databases).
    IF COL_LENGTH(N'dbo.Robots', N'LastHostId') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'LastHostname') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'HostSeenAt') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'HostMovedToRobotId') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'HostMovedAt') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.Robots')
            AND name=N'FK_Robots_HostMovedToRobotId' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots')
            AND name=N'CK_Robots_HostMoved_Complete' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Robots')
            AND name=N'IX_Robots_LastHostId' AND has_filter=1)
        THROW 51301, 'The trusted v1.30 Robots host identity columns, FK, CHECK and index are required.', 1;

    IF @version = N'1.29'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.30';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
