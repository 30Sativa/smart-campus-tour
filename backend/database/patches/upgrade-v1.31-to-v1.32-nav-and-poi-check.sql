-- Nav2 StartNav/StopNav and PoiCheckRuns (v1.32):
--   1. dbo.Robots: NavActive, NavChangedAt, LastNavErrorCode, LastNavErrorMessage, LastNavErrorAt.
--   2. dbo.RobotCommands: allow Purpose='NAV', Kind IN ('StartNav','StopNav'), and POI_CHECK GoTo/Cancel;
--      recreate UX_RobotCommands_OneOpenCancelPerLeg & UX_RobotCommands_OneGoToPerLeg on (TourId, LegId) with Purpose = 'TOUR';
--      add UX_RobotCommands_OneOpenCancelPerTarget.
--   3. dbo.PoiVerificationRecords: allow VerificationMethod='ROBOT_RUN' in CK_PoiVerificationRecords_MethodEvidence.
--   4. dbo.PoiCheckRuns: new table + indexes.
-- Rerunning on v1.32 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.31', N'1.32')
        THROW 51320, 'Expected a v1.31 schema before the v1.32 nav and POI check patch.', 1;

    IF @version = N'1.31'
    BEGIN
        -- 1. dbo.Robots nav state columns
        IF COL_LENGTH(N'dbo.Robots', N'NavActive') IS NULL
            ALTER TABLE dbo.Robots ADD NavActive BIT NOT NULL CONSTRAINT DF_Robots_NavActive DEFAULT (0);
        IF COL_LENGTH(N'dbo.Robots', N'NavChangedAt') IS NULL
            ALTER TABLE dbo.Robots ADD NavChangedAt DATETIMEOFFSET(3) NULL;
        IF COL_LENGTH(N'dbo.Robots', N'LastNavErrorCode') IS NULL
            ALTER TABLE dbo.Robots ADD LastNavErrorCode NVARCHAR(100) NULL;
        IF COL_LENGTH(N'dbo.Robots', N'LastNavErrorMessage') IS NULL
            ALTER TABLE dbo.Robots ADD LastNavErrorMessage NVARCHAR(2000) NULL;
        IF COL_LENGTH(N'dbo.Robots', N'LastNavErrorAt') IS NULL
            ALTER TABLE dbo.Robots ADD LastNavErrorAt DATETIMEOFFSET(3) NULL;

        -- 2. dbo.RobotCommands constraints & filtered unique indexes
        IF OBJECT_ID(N'dbo.CK_RobotCommands_Purpose', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Purpose;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_Purpose CHECK (Purpose IN (''TOUR'',''LOAD_MAP'',''POI_CHECK'',''ROUTE_TEST'',''MAPPING'',''NAV''));';

        IF OBJECT_ID(N'dbo.CK_RobotCommands_Kind', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Kind;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_Kind CHECK (Kind IN (''GoTo'',''Cancel'',''LoadMap'',''StartMapping'',''StopMapping'',''StartNav'',''StopNav''));';

        IF OBJECT_ID(N'dbo.CK_RobotCommands_Target', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Target;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_Target CHECK
            ((Kind = ''GoTo'' AND Purpose = ''TOUR'' AND TargetCommandId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL
                AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NOT NULL)
             OR (Kind = ''GoTo'' AND Purpose = ''POI_CHECK'' AND TargetCommandId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL AND RouteRevisionStopId IS NULL
                AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NOT NULL)
             OR (Kind = ''Cancel'' AND Purpose IN (''TOUR'',''POI_CHECK'') AND TargetCommandId IS NOT NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL
                AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL AND RouteRevisionStopId IS NULL)
             OR (Kind = ''LoadMap'' AND Purpose = ''LOAD_MAP'' AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MappingSessionId IS NULL
                AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL
                AND ((MapVersionId IS NOT NULL AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND PackageSha256 IS NOT NULL)
                     OR (MapVersionId IS NULL AND MapKey IS NULL AND FrameId IS NULL AND PackageSha256 IS NULL)))
             OR (Kind IN (''StartMapping'',''StopMapping'') AND Purpose = ''MAPPING'' AND MappingSessionId IS NOT NULL
                AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
                AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL)
             OR (Kind IN (''StartNav'',''StopNav'') AND Purpose = ''NAV'' AND MappingSessionId IS NULL
                AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
                AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL));';

        IF OBJECT_ID(N'dbo.CK_RobotCommands_Stop', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Stop;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_Stop CHECK
            (Kind <> ''GoTo'' OR Purpose <> ''TOUR'' OR (LegKind = ''TO_POI'' AND RouteRevisionStopId IS NOT NULL) OR (LegKind = ''TO_END'' AND RouteRevisionStopId IS NULL));';

        IF OBJECT_ID(N'dbo.CK_RobotCommands_IsOpen', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_IsOpen;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_IsOpen CHECK (IsOpen = CASE
            WHEN Kind = ''GoTo'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'',''UNKNOWN'') THEN 1
            WHEN Kind = ''Cancel'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'') THEN 1
            WHEN Kind IN (''LoadMap'',''StartMapping'',''StopMapping'',''StartNav'',''StopNav'') AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'') THEN 1
            ELSE 0 END);';

        IF OBJECT_ID(N'dbo.CK_RobotCommands_Delivery', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Delivery;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_Delivery CHECK
            ((State IN (''PENDING'',''EXPIRED'') AND DeliveredStreamId IS NULL AND DeliveredAt IS NULL)
             OR (Kind IN (''LoadMap'',''StartMapping'',''StopMapping'',''StartNav'',''StopNav'') AND State = ''CANCELLED'' AND ((DeliveredStreamId IS NULL AND DeliveredAt IS NULL) OR (DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL)))
             OR (State NOT IN (''PENDING'',''EXPIRED'') AND DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL));';

        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneOpenCancelPerLeg')
            DROP INDEX UX_RobotCommands_OneOpenCancelPerLeg ON dbo.RobotCommands;
        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneOpenCancelPerLeg ON dbo.RobotCommands(TourId, LegId) WHERE Kind = ''Cancel'' AND Purpose = ''TOUR'' AND IsOpen = 1;';

        IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneGoToPerLeg')
            DROP INDEX UX_RobotCommands_OneGoToPerLeg ON dbo.RobotCommands;
        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneGoToPerLeg ON dbo.RobotCommands(TourId, LegId) WHERE Kind = ''GoTo'' AND Purpose = ''TOUR'';';

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneOpenCancelPerTarget')
            EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RobotCommands_OneOpenCancelPerTarget ON dbo.RobotCommands(TargetCommandId) WHERE Kind = ''Cancel'' AND IsOpen = 1 AND TargetCommandId IS NOT NULL;';

        -- 3. dbo.PoiVerificationRecords: allow ROBOT_RUN
        IF OBJECT_ID(N'dbo.CK_PoiVerificationRecords_MethodEvidence', N'C') IS NOT NULL
            ALTER TABLE dbo.PoiVerificationRecords DROP CONSTRAINT CK_PoiVerificationRecords_MethodEvidence;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.PoiVerificationRecords WITH CHECK ADD CONSTRAINT CK_PoiVerificationRecords_MethodEvidence CHECK (
            (VerificationMethod = ''MANUAL_CHECK'' AND Reached IS NOT NULL AND Stopped IS NOT NULL AND LocalizationPassed IS NOT NULL AND CameraPresetConfirmed IS NOT NULL
                AND SourceFileSha256 IS NULL AND SourceFileContent IS NULL)
            OR (VerificationMethod = ''POSE_CAPTURE'' AND ResultCode = ''PASS'' AND Reached IS NULL AND Stopped IS NULL AND LocalizationPassed IS NULL AND CameraPresetConfirmed IS NULL
                AND SourceFileSha256 IS NOT NULL AND SourceFileContent IS NOT NULL AND DATALENGTH(SourceFileContent) BETWEEN 1 AND 65536)
            OR (VerificationMethod = ''ROBOT_RUN'' AND ResultCode = ''PASS'' AND Reached IS NULL AND Stopped IS NULL AND LocalizationPassed IS NULL AND CameraPresetConfirmed IS NULL
                AND SourceFileSha256 IS NULL AND SourceFileContent IS NULL));';

        -- 4. dbo.PoiCheckRuns
        IF OBJECT_ID(N'dbo.PoiCheckRuns', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.PoiCheckRuns
            (
                Id                       UNIQUEIDENTIFIER          NOT NULL,
                PoiRevisionId            UNIQUEIDENTIFIER          NOT NULL,
                ProposalId               UNIQUEIDENTIFIER          NOT NULL,
                MapVersionId             UNIQUEIDENTIFIER          NOT NULL,
                PhysicalRobotId          UNIQUEIDENTIFIER          NOT NULL,
                RobotCommandId           UNIQUEIDENTIFIER          NOT NULL,
                StartedByUserId          UNIQUEIDENTIFIER          NOT NULL,
                StartedAt                DATETIMEOFFSET(3)         NOT NULL,
                Status                   VARCHAR(20)               NOT NULL,
                ArrivedX                 FLOAT                     NULL,
                ArrivedY                 FLOAT                     NULL,
                ArrivedYawDeg            FLOAT                     NULL,
                DistanceErrorM           FLOAT                     NULL,
                YawErrorDeg              FLOAT                     NULL,
                FailureCode              NVARCHAR(100)             NULL,
                FailureMessage           NVARCHAR(1000)            NULL,
                CameraConfirmedAt        DATETIMEOFFSET(3)         NULL,
                CameraConfirmedByUserId  UNIQUEIDENTIFIER          NULL,
                CameraNote               NVARCHAR(1000)            NULL,
                Result                   VARCHAR(10)               NULL,
                FinishedAt               DATETIMEOFFSET(3)         NULL,

                CONSTRAINT PK_PoiCheckRuns PRIMARY KEY (Id),
                CONSTRAINT FK_PoiCheckRuns_PoiRevisionId FOREIGN KEY (PoiRevisionId) REFERENCES dbo.PoiProposalRevisions(Id),
                CONSTRAINT FK_PoiCheckRuns_ProposalId FOREIGN KEY (ProposalId) REFERENCES dbo.PoiProposals(Id),
                CONSTRAINT FK_PoiCheckRuns_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
                CONSTRAINT FK_PoiCheckRuns_PhysicalRobotId FOREIGN KEY (PhysicalRobotId) REFERENCES dbo.Robots(Id),
                CONSTRAINT FK_PoiCheckRuns_RobotCommandId FOREIGN KEY (RobotCommandId) REFERENCES dbo.RobotCommands(Id),
                CONSTRAINT FK_PoiCheckRuns_StartedByUserId FOREIGN KEY (StartedByUserId) REFERENCES dbo.Users(Id),
                CONSTRAINT FK_PoiCheckRuns_CameraConfirmedByUserId FOREIGN KEY (CameraConfirmedByUserId) REFERENCES dbo.Users(Id),
                CONSTRAINT CK_PoiCheckRuns_Status CHECK (Status IN ('Queued','Running','Arrived','Deviated','Failed','TimedOut','Cancelled')),
                CONSTRAINT CK_PoiCheckRuns_Result CHECK (Result IS NULL OR Result IN ('PASS','FAIL'))
            );
            CREATE INDEX IX_PoiCheckRuns_PoiRevision_StartedAt ON dbo.PoiCheckRuns(PoiRevisionId, StartedAt DESC);
            CREATE UNIQUE INDEX UX_PoiCheckRuns_RobotCommand ON dbo.PoiCheckRuns(RobotCommandId);
            EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_PoiCheckRuns_OneOpenPerRobot ON dbo.PoiCheckRuns(PhysicalRobotId) WHERE Status IN (''Queued'', ''Running'');';
        END;
    END;

    -- Post-checks (run on both upgraded and already-v1.32 databases).
    IF COL_LENGTH(N'dbo.Robots', N'NavActive') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'NavChangedAt') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'LastNavErrorCode') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'LastNavErrorMessage') IS NULL
        OR COL_LENGTH(N'dbo.Robots', N'LastNavErrorAt') IS NULL
        OR OBJECT_ID(N'dbo.PoiCheckRuns', N'U') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Purpose' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Kind' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Target' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Stop' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_IsOpen' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Delivery' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiVerificationRecords')
            AND name=N'CK_PoiVerificationRecords_MethodEvidence' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiCheckRuns')
            AND name=N'CK_PoiCheckRuns_Status' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiCheckRuns')
            AND name=N'CK_PoiCheckRuns_Result' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'UX_RobotCommands_OneOpenCancelPerTarget' AND has_filter=1 AND is_unique=1)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiCheckRuns')
            AND name=N'IX_PoiCheckRuns_PoiRevision_StartedAt')
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiCheckRuns')
            AND name=N'UX_PoiCheckRuns_RobotCommand' AND is_unique=1)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiCheckRuns')
            AND name=N'UX_PoiCheckRuns_OneOpenPerRobot' AND has_filter=1 AND is_unique=1)
        THROW 51321, 'The trusted v1.32 Nav and PoiCheckRuns columns, constraints and indexes are required.', 1;

    IF @version = N'1.31'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.32';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
