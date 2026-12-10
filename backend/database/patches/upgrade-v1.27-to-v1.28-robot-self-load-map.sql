-- Robot self-load map (ADR-0090): extend dbo.RobotCommands for LoadMap commands (Purpose, nullable TourId/LegId/LegKind,
-- MapVersionId, PackageSha256, UX_RobotCommands_OneOpenPrimary) and add dbo.RobotMapLoads (1:1 satellite table so robot
-- map-load reports never bump Robots.RowVersion). Rerunning on v1.28 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.27', N'1.28')
        THROW 51280, 'Expected a v1.27 schema before the v1.28 robot self-load map patch.', 1;

    IF @version = N'1.27'
    BEGIN
        -- 1. Drop constraints and indexes on RobotCommands that block column alterations or are replaced.
        IF OBJECT_ID(N'dbo.CK_RobotCommands_Kind', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Kind;
        IF OBJECT_ID(N'dbo.CK_RobotCommands_LegKind', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_LegKind;
        IF OBJECT_ID(N'dbo.CK_RobotCommands_CancelState', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_CancelState;
        IF OBJECT_ID(N'dbo.CK_RobotCommands_Target', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Target;
        IF OBJECT_ID(N'dbo.CK_RobotCommands_Stop', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Stop;
        IF OBJECT_ID(N'dbo.CK_RobotCommands_IsOpen', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_IsOpen;
        IF OBJECT_ID(N'dbo.CK_RobotCommands_Delivery', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Delivery;

        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneOpenGoTo')
            DROP INDEX UX_RobotCommands_OneOpenGoTo ON dbo.RobotCommands;
        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneOpenCancelPerLeg')
            DROP INDEX UX_RobotCommands_OneOpenCancelPerLeg ON dbo.RobotCommands;
        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneGoToPerLeg')
            DROP INDEX UX_RobotCommands_OneGoToPerLeg ON dbo.RobotCommands;
        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'IX_RobotCommands_Tour')
            DROP INDEX IX_RobotCommands_Tour ON dbo.RobotCommands;

        -- 2. Add Purpose, MapVersionId, PackageSha256 and make TourId/LegId/LegKind nullable.
        IF COL_LENGTH(N'dbo.RobotCommands', N'Purpose') IS NULL
            ALTER TABLE dbo.RobotCommands ADD Purpose VARCHAR(20) NOT NULL CONSTRAINT DF_RobotCommands_Purpose DEFAULT 'TOUR';
        IF COL_LENGTH(N'dbo.RobotCommands', N'MapVersionId') IS NULL
            ALTER TABLE dbo.RobotCommands ADD MapVersionId UNIQUEIDENTIFIER NULL;
        IF COL_LENGTH(N'dbo.RobotCommands', N'PackageSha256') IS NULL
            ALTER TABLE dbo.RobotCommands ADD PackageSha256 BINARY(32) NULL;

        ALTER TABLE dbo.RobotCommands ALTER COLUMN TourId UNIQUEIDENTIFIER NULL;
        ALTER TABLE dbo.RobotCommands ALTER COLUMN LegId UNIQUEIDENTIFIER NULL;
        ALTER TABLE dbo.RobotCommands ALTER COLUMN LegKind VARCHAR(10) NULL;

        -- 3. Add FK, updated CHECK constraints, and indexes (deferred so new columns compile).
        IF OBJECT_ID(N'dbo.FK_RobotCommands_MapVersionId', N'F') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT FK_RobotCommands_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id);';

        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD
            CONSTRAINT CK_RobotCommands_Purpose CHECK (Purpose IN (''TOUR'',''LOAD_MAP'',''POI_CHECK'',''ROUTE_TEST'',''MAPPING'')),
            CONSTRAINT CK_RobotCommands_PurposeTour CHECK
                ((Purpose = ''TOUR'' AND TourId IS NOT NULL AND LegId IS NOT NULL AND LegKind IS NOT NULL)
                 OR (Purpose <> ''TOUR'' AND TourId IS NULL AND LegId IS NULL AND LegKind IS NULL)),
            CONSTRAINT CK_RobotCommands_Kind CHECK (Kind IN (''GoTo'',''Cancel'',''LoadMap'')),
            CONSTRAINT CK_RobotCommands_LegKind CHECK (LegKind IS NULL OR LegKind IN (''TO_POI'',''TO_END'')),
            CONSTRAINT CK_RobotCommands_CancelState CHECK (Kind <> ''Cancel'' OR State IN (''PENDING'',''DELIVERED'',''ACCEPTED'',''REJECTED'',''EXPIRED'',''UNKNOWN'')),
            CONSTRAINT CK_RobotCommands_Target CHECK
                ((Kind = ''GoTo'' AND Purpose = ''TOUR'' AND TargetCommandId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
                    AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NOT NULL)
                 OR (Kind = ''Cancel'' AND Purpose = ''TOUR'' AND TargetCommandId IS NOT NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
                    AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL AND RouteRevisionStopId IS NULL)
                 OR (Kind = ''LoadMap'' AND Purpose = ''LOAD_MAP'' AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL
                    AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL
                    AND ((MapVersionId IS NOT NULL AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND PackageSha256 IS NOT NULL)
                         OR (MapVersionId IS NULL AND MapKey IS NULL AND FrameId IS NULL AND PackageSha256 IS NULL)))),
            CONSTRAINT CK_RobotCommands_Stop CHECK
                (Kind <> ''GoTo'' OR (LegKind = ''TO_POI'' AND RouteRevisionStopId IS NOT NULL) OR (LegKind = ''TO_END'' AND RouteRevisionStopId IS NULL)),
            CONSTRAINT CK_RobotCommands_IsOpen CHECK (IsOpen = CASE
                WHEN Kind = ''GoTo'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'',''UNKNOWN'') THEN 1
                WHEN Kind = ''Cancel'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'') THEN 1
                WHEN Kind = ''LoadMap'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'') THEN 1
                ELSE 0 END),
            CONSTRAINT CK_RobotCommands_Delivery CHECK
                ((State IN (''PENDING'',''EXPIRED'') AND DeliveredStreamId IS NULL AND DeliveredAt IS NULL)
                 OR (Kind = ''LoadMap'' AND State = ''CANCELLED'' AND ((DeliveredStreamId IS NULL AND DeliveredAt IS NULL) OR (DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL)))
                 OR (State NOT IN (''PENDING'',''EXPIRED'') AND DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL));';

        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneOpenPrimary ON dbo.RobotCommands(RobotId) WHERE Kind <> ''Cancel'' AND IsOpen = 1;';
        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneOpenCancelPerLeg ON dbo.RobotCommands(LegId) WHERE Kind = ''Cancel'' AND IsOpen = 1;';
        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneGoToPerLeg ON dbo.RobotCommands(LegId) WHERE Kind = ''GoTo'';';
        EXEC sys.sp_executesql N'CREATE INDEX IX_RobotCommands_Tour ON dbo.RobotCommands(TourId, IssuedAt);';

        -- 4. Create dbo.RobotMapLoads (1:1 satellite table for robot map load state).
        IF OBJECT_ID(N'dbo.RobotMapLoads', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.RobotMapLoads
            (
                RobotId                  UNIQUEIDENTIFIER          NOT NULL,
                LoadedMapVersionId       UNIQUEIDENTIFIER          NULL,
                LoadedPackageSha256      BINARY(32)                NULL,
                MapLoadedAt              DATETIMEOFFSET(3)         NULL,
                LastMapLoadErrorCode     NVARCHAR(100)             NULL,
                LastMapLoadErrorAt       DATETIMEOFFSET(3)         NULL,
                UpdatedAt                DATETIMEOFFSET(3)         NOT NULL,

                CONSTRAINT PK_RobotMapLoads PRIMARY KEY (RobotId),
                CONSTRAINT FK_RobotMapLoads_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
                CONSTRAINT FK_RobotMapLoads_LoadedMapVersionId FOREIGN KEY (LoadedMapVersionId) REFERENCES dbo.MapVersions(Id),
                CONSTRAINT CK_RobotMapLoads_Loaded CHECK
                    ((LoadedMapVersionId IS NULL AND LoadedPackageSha256 IS NULL AND MapLoadedAt IS NULL)
                     OR (LoadedMapVersionId IS NOT NULL AND LoadedPackageSha256 IS NOT NULL AND MapLoadedAt IS NOT NULL)),
                CONSTRAINT CK_RobotMapLoads_Error CHECK
                    ((LastMapLoadErrorCode IS NULL AND LastMapLoadErrorAt IS NULL)
                     OR (LastMapLoadErrorCode IS NOT NULL AND LastMapLoadErrorAt IS NOT NULL))
            );
        END;
    END;

    -- Post-checks (run on both upgraded and already-v1.28 databases).
    IF COL_LENGTH(N'dbo.RobotCommands', N'Purpose') IS NULL
        OR COL_LENGTH(N'dbo.RobotCommands', N'MapVersionId') IS NULL
        OR COL_LENGTH(N'dbo.RobotCommands', N'PackageSha256') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_PurposeTour' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'UX_RobotCommands_OneOpenPrimary' AND is_unique=1 AND has_filter=1)
        THROW 51281, 'The trusted v1.28 RobotCommands LoadMap columns, CHECKs and unique index are required.', 1;

    IF OBJECT_ID(N'dbo.RobotMapLoads', N'U') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotMapLoads')
            AND name=N'CK_RobotMapLoads_Loaded' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotMapLoads')
            AND name=N'CK_RobotMapLoads_Error' AND is_disabled=0 AND is_not_trusted=0)
        THROW 51281, 'The trusted v1.28 RobotMapLoads table and CHECKs are required.', 1;

    IF @version = N'1.27'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.28';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
