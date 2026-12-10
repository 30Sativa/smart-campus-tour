-- Robot scans a map from the web (ADR-0092): dbo.MappingSessions, RobotCommands StartMapping/StopMapping
-- (Kind widened to VARCHAR(20), MappingSessionId), MapVersions.Source/SourceMapVersionId/ScannedByRobotId/ScanStartedAt/
-- ScanEndedAt (existing rows become UPLOAD), and CK_Robots_FirstAcceptedSync_Complete relaxed so a command poll with the
-- current key can confirm the connection of a robot without a map. Rerunning on v1.29 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.28', N'1.29')
        THROW 51290, 'Expected a v1.28 schema before the v1.29 robot map scan patch.', 1;

    IF @version = N'1.28'
    BEGIN
        -- 1. Robots: a connection may be confirmed before the first accepted Fleet Sync report gives its map/frame.
        IF OBJECT_ID(N'dbo.CK_Robots_FirstAcceptedSync_Complete', N'C') IS NOT NULL
            ALTER TABLE dbo.Robots DROP CONSTRAINT CK_Robots_FirstAcceptedSync_Complete;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.Robots WITH CHECK ADD CONSTRAINT CK_Robots_FirstAcceptedSync_Complete CHECK
        ((FirstAcceptedMapKey IS NULL AND FirstAcceptedFrameId IS NULL) OR
         (FirstAcceptedSyncAt IS NOT NULL AND FirstAcceptedMapKey IS NOT NULL AND FirstAcceptedFrameId IS NOT NULL));';

        -- 2. MapVersions source columns; every existing version is a manual upload.
        IF COL_LENGTH(N'dbo.MapVersions', N'Source') IS NULL
            ALTER TABLE dbo.MapVersions ADD Source VARCHAR(20) NOT NULL CONSTRAINT DF_MapVersions_Source DEFAULT 'UPLOAD';
        IF COL_LENGTH(N'dbo.MapVersions', N'SourceMapVersionId') IS NULL
            ALTER TABLE dbo.MapVersions ADD SourceMapVersionId UNIQUEIDENTIFIER NULL;
        IF COL_LENGTH(N'dbo.MapVersions', N'ScannedByRobotId') IS NULL
            ALTER TABLE dbo.MapVersions ADD ScannedByRobotId UNIQUEIDENTIFIER NULL;
        IF COL_LENGTH(N'dbo.MapVersions', N'ScanStartedAt') IS NULL
            ALTER TABLE dbo.MapVersions ADD ScanStartedAt DATETIMEOFFSET(3) NULL;
        IF COL_LENGTH(N'dbo.MapVersions', N'ScanEndedAt') IS NULL
            ALTER TABLE dbo.MapVersions ADD ScanEndedAt DATETIMEOFFSET(3) NULL;
        IF OBJECT_ID(N'dbo.FK_MapVersions_SourceMapVersionId', N'F') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.MapVersions WITH CHECK ADD CONSTRAINT FK_MapVersions_SourceMapVersionId FOREIGN KEY (SourceMapVersionId) REFERENCES dbo.MapVersions(Id);';
        IF OBJECT_ID(N'dbo.FK_MapVersions_ScannedByRobotId', N'F') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.MapVersions WITH CHECK ADD CONSTRAINT FK_MapVersions_ScannedByRobotId FOREIGN KEY (ScannedByRobotId) REFERENCES dbo.Robots(Id);';
        IF OBJECT_ID(N'dbo.CK_MapVersions_Source', N'C') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.MapVersions WITH CHECK ADD CONSTRAINT CK_MapVersions_Source CHECK (Source IN (''UPLOAD'',''ROBOT_SCAN'',''EDITED''));';
        IF OBJECT_ID(N'dbo.CK_MapVersions_SourceDetail', N'C') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.MapVersions WITH CHECK ADD CONSTRAINT CK_MapVersions_SourceDetail CHECK
                    ((Source = ''UPLOAD'' AND SourceMapVersionId IS NULL AND ScannedByRobotId IS NULL AND ScanStartedAt IS NULL AND ScanEndedAt IS NULL)
                     OR (Source = ''ROBOT_SCAN'' AND SourceMapVersionId IS NULL AND ScannedByRobotId IS NOT NULL
                         AND ScanStartedAt IS NOT NULL AND ScanEndedAt IS NOT NULL AND ScanEndedAt >= ScanStartedAt)
                     OR (Source = ''EDITED'' AND SourceMapVersionId IS NOT NULL AND SourceMapVersionId <> Id
                         AND ScannedByRobotId IS NULL AND ScanStartedAt IS NULL AND ScanEndedAt IS NULL));';

        -- 3. RobotCommands: drop what references Kind so it can widen to VARCHAR(20) ("StartMapping" has 12 letters).
        IF OBJECT_ID(N'dbo.CK_RobotCommands_Kind', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Kind;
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
        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneOpenPrimary')
            DROP INDEX UX_RobotCommands_OneOpenPrimary ON dbo.RobotCommands;
        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneOpenCancelPerLeg')
            DROP INDEX UX_RobotCommands_OneOpenCancelPerLeg ON dbo.RobotCommands;
        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneGoToPerLeg')
            DROP INDEX UX_RobotCommands_OneGoToPerLeg ON dbo.RobotCommands;
        ALTER TABLE dbo.RobotCommands ALTER COLUMN Kind VARCHAR(20) NOT NULL;
        IF COL_LENGTH(N'dbo.RobotCommands', N'MappingSessionId') IS NULL
            ALTER TABLE dbo.RobotCommands ADD MappingSessionId UNIQUEIDENTIFIER NULL;

        -- 4. MappingSessions.
        IF OBJECT_ID(N'dbo.MappingSessions', N'U') IS NULL
        BEGIN
            EXEC sys.sp_executesql N'CREATE TABLE dbo.MappingSessions
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Id phiên quét, gửi trên wire là mappingSessionId.
    RobotId                  UNIQUEIDENTIFIER          NOT NULL, -- FK tới Robots.Id; robot quét.
    AreaKey                  NVARCHAR(100)             NOT NULL, -- FK tới MapAreas.AreaKey; khu vực đích (có thể tạo cùng transaction).
    StartedByUserId          UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id; Technical Staff bấm Bắt đầu quét.
    RequestId                UNIQUEIDENTIFIER          NOT NULL, -- Khóa idempotency của yêu cầu bắt đầu, theo người bắt đầu.
    StartedAt                DATETIMEOFFSET(3)         NOT NULL, -- Lúc tạo phiên, UTC.
    EndedAt                  DATETIMEOFFSET(3)         NULL,     -- Lúc phiên đóng (COMPLETED/CANCELLED/FAILED), UTC.
    State                    VARCHAR(20)               NOT NULL, -- RUNNING | SAVING | COMPLETED | CANCELLED | FAILED.
    EndReason                VARCHAR(100)              NULL,     -- Mã UPPER_SNAKE khi CANCELLED/FAILED (CANCELLED_BY_STAFF, ROBOT_LOST, SAVE_FAILED...).
    EndNote                  NVARCHAR(500)             NULL,     -- Lý do Technical Staff nhập khi Hủy.
    ResultMapVersionId       UNIQUEIDENTIFIER          NULL,     -- FK tới MapVersions.Id; chỉ COMPLETED.
    StartCommandId           UNIQUEIDENTIFIER          NULL,     -- FK tới RobotCommands.Id; lệnh StartMapping của phiên.
    StopCommandId            UNIQUEIDENTIFIER          NULL,     -- FK tới RobotCommands.Id; lệnh StopMapping lưu gói (không phải lệnh hủy discard).
    LastPreviewAt            DATETIMEOFFSET(3)         NULL,     -- Lần gần nhất server nhận khung xem trước (ghi thưa); khung ảnh chỉ ở bộ nhớ.
    RowVersion               ROWVERSION                NOT NULL, -- Token đồng thời do SQL Server tự đổi khi ghi.

    CONSTRAINT PK_MappingSessions PRIMARY KEY (Id),
    CONSTRAINT FK_MappingSessions_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_MappingSessions_AreaKey FOREIGN KEY (AreaKey) REFERENCES dbo.MapAreas(AreaKey),
    CONSTRAINT FK_MappingSessions_StartedByUserId FOREIGN KEY (StartedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_MappingSessions_ResultMapVersionId FOREIGN KEY (ResultMapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_MappingSessions_StartCommandId FOREIGN KEY (StartCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT FK_MappingSessions_StopCommandId FOREIGN KEY (StopCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT UQ_MappingSessions_StarterRequest UNIQUE (StartedByUserId, RequestId),
    CONSTRAINT CK_MappingSessions_State CHECK (State IN (''RUNNING'',''SAVING'',''COMPLETED'',''CANCELLED'',''FAILED'')),
    CONSTRAINT CK_MappingSessions_End CHECK
        ((State = ''RUNNING'' AND EndedAt IS NULL AND EndReason IS NULL AND ResultMapVersionId IS NULL)
         OR (State = ''SAVING'' AND EndedAt IS NULL AND EndReason IS NULL AND ResultMapVersionId IS NULL AND StopCommandId IS NOT NULL)
         OR (State = ''COMPLETED'' AND EndedAt IS NOT NULL AND EndReason IS NULL AND ResultMapVersionId IS NOT NULL AND StopCommandId IS NOT NULL)
         OR (State IN (''CANCELLED'',''FAILED'') AND EndedAt IS NOT NULL AND EndReason IS NOT NULL AND ResultMapVersionId IS NULL)),
    CONSTRAINT CK_MappingSessions_EndedAfterStart CHECK (EndedAt IS NULL OR EndedAt >= StartedAt),
    CONSTRAINT CK_MappingSessions_EndReason CHECK (EndReason IS NULL OR (LEN(EndReason) > 0 AND EndReason NOT LIKE ''%[^A-Z0-9_]%''))
);';
            EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_MappingSessions_ActiveRobot ON dbo.MappingSessions(RobotId) WHERE State IN (''RUNNING'',''SAVING'');';
            EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_MappingSessions_ActiveArea ON dbo.MappingSessions(AreaKey) WHERE State IN (''RUNNING'',''SAVING'');';
            EXEC sys.sp_executesql N'CREATE INDEX IX_MappingSessions_StartedAt ON dbo.MappingSessions(StartedAt DESC, Id);';
        END;
        IF OBJECT_ID(N'dbo.FK_RobotCommands_MappingSessionId', N'F') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT FK_RobotCommands_MappingSessionId FOREIGN KEY (MappingSessionId) REFERENCES dbo.MappingSessions(Id);';

        -- 5. Re-add the RobotCommands CHECKs and filtered indexes with the mapping kinds (deferred so new columns compile).
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD
            CONSTRAINT CK_RobotCommands_Kind CHECK (Kind IN (''GoTo'',''Cancel'',''LoadMap'',''StartMapping'',''StopMapping'')),
            CONSTRAINT CK_RobotCommands_CancelState CHECK (Kind <> ''Cancel'' OR State IN (''PENDING'',''DELIVERED'',''ACCEPTED'',''REJECTED'',''EXPIRED'',''UNKNOWN'')),
            CONSTRAINT CK_RobotCommands_Target CHECK
                ((Kind = ''GoTo'' AND Purpose = ''TOUR'' AND TargetCommandId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL
                    AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NOT NULL)
                 OR (Kind = ''Cancel'' AND Purpose = ''TOUR'' AND TargetCommandId IS NOT NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL
                    AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL AND RouteRevisionStopId IS NULL)
                 OR (Kind = ''LoadMap'' AND Purpose = ''LOAD_MAP'' AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MappingSessionId IS NULL
                    AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL
                    AND ((MapVersionId IS NOT NULL AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND PackageSha256 IS NOT NULL)
                         OR (MapVersionId IS NULL AND MapKey IS NULL AND FrameId IS NULL AND PackageSha256 IS NULL)))
                 OR (Kind IN (''StartMapping'',''StopMapping'') AND Purpose = ''MAPPING'' AND MappingSessionId IS NOT NULL
                    AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
                    AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL)),
            CONSTRAINT CK_RobotCommands_Stop CHECK
                (Kind <> ''GoTo'' OR (LegKind = ''TO_POI'' AND RouteRevisionStopId IS NOT NULL) OR (LegKind = ''TO_END'' AND RouteRevisionStopId IS NULL)),
            CONSTRAINT CK_RobotCommands_IsOpen CHECK (IsOpen = CASE
                WHEN Kind = ''GoTo'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'',''UNKNOWN'') THEN 1
                WHEN Kind = ''Cancel'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'') THEN 1
                WHEN Kind IN (''LoadMap'',''StartMapping'',''StopMapping'') AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'') THEN 1
                ELSE 0 END),
            CONSTRAINT CK_RobotCommands_Delivery CHECK
                ((State IN (''PENDING'',''EXPIRED'') AND DeliveredStreamId IS NULL AND DeliveredAt IS NULL)
                 OR (Kind IN (''LoadMap'',''StartMapping'',''StopMapping'') AND State = ''CANCELLED'' AND ((DeliveredStreamId IS NULL AND DeliveredAt IS NULL) OR (DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL)))
                 OR (State NOT IN (''PENDING'',''EXPIRED'') AND DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL));';
        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneOpenPrimary ON dbo.RobotCommands(RobotId) WHERE Kind <> ''Cancel'' AND IsOpen = 1;';
        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneOpenCancelPerLeg ON dbo.RobotCommands(LegId) WHERE Kind = ''Cancel'' AND IsOpen = 1;';
        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneGoToPerLeg ON dbo.RobotCommands(LegId) WHERE Kind = ''GoTo'';';
    END;

    -- Post-checks (run on both upgraded and already-v1.29 databases).
    IF COL_LENGTH(N'dbo.RobotCommands', N'MappingSessionId') IS NULL
        OR COL_LENGTH(N'dbo.RobotCommands', N'Kind') <> 20
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Kind' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%StartMapping%')
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Target' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%MappingSessionId%')
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'UX_RobotCommands_OneOpenPrimary' AND is_unique=1 AND has_filter=1)
        THROW 51291, 'The trusted v1.29 RobotCommands mapping kinds, MappingSessionId and unique index are required.', 1;

    IF OBJECT_ID(N'dbo.MappingSessions', N'U') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MappingSessions')
            AND name=N'CK_MappingSessions_End' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MappingSessions')
            AND name=N'UX_MappingSessions_ActiveRobot' AND is_unique=1 AND has_filter=1)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MappingSessions')
            AND name=N'UX_MappingSessions_ActiveArea' AND is_unique=1 AND has_filter=1)
        THROW 51291, 'The trusted v1.29 MappingSessions table, CHECKs and unique indexes are required.', 1;

    IF COL_LENGTH(N'dbo.MapVersions', N'Source') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersions')
            AND name=N'CK_MapVersions_SourceDetail' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots')
            AND name=N'CK_Robots_FirstAcceptedSync_Complete' AND is_disabled=0 AND is_not_trusted=0)
        THROW 51291, 'The trusted v1.29 MapVersions source and Robots first-connection CHECKs are required.', 1;

    IF @version = N'1.28'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.29';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
