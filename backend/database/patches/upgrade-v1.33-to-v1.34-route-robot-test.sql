-- Route test by real robot and POI check photo (v1.34, ADR-0098 route test by robot, ADR-0095 POI check photo):
--   1. dbo.PoiCheckRuns: nullable PhotoRef NVARCHAR(500) under trusted CK_PoiCheckRuns_PhotoRef (https only).
--   2. dbo.RouteTestRuns: nullable VerificationMethod VARCHAR(20) under trusted CK_RouteTestRuns_VerificationMethod
--      (NULL = old manual record, 'ROBOT_RUN' = written by a passed real-robot run).
--   3. dbo.RobotCommands: CK_RobotCommands_Target also allows GoTo/Cancel with Purpose = 'ROUTE_TEST' (same shape as POI_CHECK).
--   4. New dbo.RouteRobotTestRuns, dbo.RouteRobotTestLegs and dbo.RobotLegEvidence with their indexes.
-- Existing rows keep NULL (no backfill). Rerunning on v1.34 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.33', N'1.34')
        THROW 51340, 'Expected a v1.33 schema before the v1.34 route robot test patch.', 1;

    IF @version = N'1.33'
    BEGIN
        -- 1. dbo.PoiCheckRuns.PhotoRef
        IF COL_LENGTH(N'dbo.PoiCheckRuns', N'PhotoRef') IS NULL
            ALTER TABLE dbo.PoiCheckRuns ADD PhotoRef NVARCHAR(500) NULL;
        IF OBJECT_ID(N'dbo.CK_PoiCheckRuns_PhotoRef', N'C') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.PoiCheckRuns WITH CHECK ADD CONSTRAINT CK_PoiCheckRuns_PhotoRef CHECK (PhotoRef IS NULL OR PhotoRef LIKE N''https://%'');';

        -- 2. dbo.RouteTestRuns.VerificationMethod
        IF COL_LENGTH(N'dbo.RouteTestRuns', N'VerificationMethod') IS NULL
            ALTER TABLE dbo.RouteTestRuns ADD VerificationMethod VARCHAR(20) NULL;
        IF OBJECT_ID(N'dbo.CK_RouteTestRuns_VerificationMethod', N'C') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.RouteTestRuns WITH CHECK ADD CONSTRAINT CK_RouteTestRuns_VerificationMethod CHECK (VerificationMethod IS NULL OR VerificationMethod = ''ROBOT_RUN'');';

        -- 3. dbo.RobotCommands: ROUTE_TEST GoTo/Cancel (every existing row already satisfies the stricter old CHECK).
        IF OBJECT_ID(N'dbo.CK_RobotCommands_Target', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Target;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_Target CHECK
        ((Kind = ''GoTo'' AND Purpose = ''TOUR'' AND TargetCommandId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL
            AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NOT NULL)
         OR (Kind = ''GoTo'' AND Purpose IN (''POI_CHECK'',''ROUTE_TEST'') AND TargetCommandId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL AND RouteRevisionStopId IS NULL
            AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NOT NULL)
         OR (Kind = ''Cancel'' AND Purpose IN (''TOUR'',''POI_CHECK'',''ROUTE_TEST'') AND TargetCommandId IS NOT NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL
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

        -- 4. New tables
        IF OBJECT_ID(N'dbo.RouteRobotTestRuns', N'U') IS NULL
        BEGIN
            EXEC sys.sp_executesql N'CREATE TABLE dbo.RouteRobotTestRuns
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    RouteRevisionId          UNIQUEIDENTIFIER          NOT NULL,
    MapVersionId             UNIQUEIDENTIFIER          NOT NULL,
    RobotId                  UNIQUEIDENTIFIER          NOT NULL,
    StartedByUserId          UNIQUEIDENTIFIER          NOT NULL,
    StartedAt                DATETIMEOFFSET(3)         NOT NULL,
    Status                   VARCHAR(20)               NOT NULL,
    CurrentLegIndex          INT                       NOT NULL,
    FailureCode              NVARCHAR(100)             NULL,
    FailureMessage           NVARCHAR(1000)            NULL,
    FinishedAt               DATETIMEOFFSET(3)         NULL,
    RouteTestRunId           UNIQUEIDENTIFIER          NULL,

    CONSTRAINT PK_RouteRobotTestRuns PRIMARY KEY (Id),
    CONSTRAINT FK_RouteRobotTestRuns_RouteRevisionId FOREIGN KEY (RouteRevisionId) REFERENCES dbo.RouteRevisions(Id),
    CONSTRAINT FK_RouteRobotTestRuns_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_RouteRobotTestRuns_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_RouteRobotTestRuns_StartedByUserId FOREIGN KEY (StartedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_RouteRobotTestRuns_RouteTestRunId FOREIGN KEY (RouteTestRunId) REFERENCES dbo.RouteTestRuns(Id),
    CONSTRAINT CK_RouteRobotTestRuns_Status CHECK (Status IN (''Queued'',''Running'',''Passed'',''Failed'',''Cancelled'',''TimedOut'')),
    CONSTRAINT CK_RouteRobotTestRuns_CurrentLegIndex CHECK (CurrentLegIndex >= 0)
);';
            EXEC sys.sp_executesql N'CREATE INDEX IX_RouteRobotTestRuns_Revision ON dbo.RouteRobotTestRuns(RouteRevisionId, StartedAt DESC);';
            EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RouteRobotTestRuns_OpenRobot ON dbo.RouteRobotTestRuns(RobotId) WHERE Status IN (''Queued'', ''Running'');';
        END;

        IF OBJECT_ID(N'dbo.RouteRobotTestLegs', N'U') IS NULL
        BEGIN
            EXEC sys.sp_executesql N'CREATE TABLE dbo.RouteRobotTestLegs
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    RunId                    UNIQUEIDENTIFIER          NOT NULL,
    LegIndex                 INT                       NOT NULL,
    FromNode                 NVARCHAR(64)              NOT NULL,
    ToNode                   NVARCHAR(64)              NOT NULL,
    TargetX                  DECIMAL(10,4)             NOT NULL,
    TargetY                  DECIMAL(10,4)             NOT NULL,
    TargetYaw                DECIMAL(9,6)              NOT NULL,
    RobotCommandId           UNIQUEIDENTIFIER          NULL,
    Status                   VARCHAR(20)               NOT NULL,
    ArrivedX                 FLOAT                     NULL,
    ArrivedY                 FLOAT                     NULL,
    DistanceErrorM           FLOAT                     NULL,
    StartedAt                DATETIMEOFFSET(3)         NULL,
    FinishedAt               DATETIMEOFFSET(3)         NULL,

    CONSTRAINT PK_RouteRobotTestLegs PRIMARY KEY (Id),
    CONSTRAINT FK_RouteRobotTestLegs_RunId FOREIGN KEY (RunId) REFERENCES dbo.RouteRobotTestRuns(Id),
    CONSTRAINT FK_RouteRobotTestLegs_RobotCommandId FOREIGN KEY (RobotCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT UQ_RouteRobotTestLegs_RunLeg UNIQUE (RunId, LegIndex),
    CONSTRAINT CK_RouteRobotTestLegs_LegIndex CHECK (LegIndex >= 0),
    CONSTRAINT CK_RouteRobotTestLegs_Status CHECK (Status IN (''Pending'',''Running'',''Arrived'',''Deviated'',''Failed''))
);';
            EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_RouteRobotTestLegs_RobotCommand ON dbo.RouteRobotTestLegs(RobotCommandId) WHERE RobotCommandId IS NOT NULL;';
        END;

        IF OBJECT_ID(N'dbo.RobotLegEvidence', N'U') IS NULL
        BEGIN
            EXEC sys.sp_executesql N'CREATE TABLE dbo.RobotLegEvidence
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    MapVersionId             UNIQUEIDENTIFIER          NOT NULL,
    FromNode                 NVARCHAR(64)              NOT NULL,
    ToNode                   NVARCHAR(64)              NOT NULL,
    TourId                   UNIQUEIDENTIFIER          NULL,
    RouteRobotTestRunId      UNIQUEIDENTIFIER          NULL,
    RobotCommandId           UNIQUEIDENTIFIER          NOT NULL,
    ArrivedAt                DATETIMEOFFSET(3)         NOT NULL,
    DistanceErrorM           FLOAT                     NOT NULL,
    [Within]                 BIT                       NOT NULL,

    CONSTRAINT PK_RobotLegEvidence PRIMARY KEY (Id),
    CONSTRAINT FK_RobotLegEvidence_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_RobotLegEvidence_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_RobotLegEvidence_RouteRobotTestRunId FOREIGN KEY (RouteRobotTestRunId) REFERENCES dbo.RouteRobotTestRuns(Id),
    CONSTRAINT FK_RobotLegEvidence_RobotCommandId FOREIGN KEY (RobotCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT UQ_RobotLegEvidence_RobotCommand UNIQUE (RobotCommandId),
    CONSTRAINT CK_RobotLegEvidence_Source CHECK
        ((TourId IS NOT NULL AND RouteRobotTestRunId IS NULL) OR (TourId IS NULL AND RouteRobotTestRunId IS NOT NULL))
);';
            EXEC sys.sp_executesql N'CREATE INDEX IX_RobotLegEvidence_MapLeg ON dbo.RobotLegEvidence(MapVersionId, FromNode, ToNode);';
        END;
    END;

    -- Post-checks (run on both upgraded and already-v1.34 databases).
    IF COL_LENGTH(N'dbo.PoiCheckRuns', N'PhotoRef') IS NULL
        OR COL_LENGTH(N'dbo.RouteTestRuns', N'VerificationMethod') IS NULL
        OR OBJECT_ID(N'dbo.RouteRobotTestRuns', N'U') IS NULL
        OR OBJECT_ID(N'dbo.RouteRobotTestLegs', N'U') IS NULL
        OR OBJECT_ID(N'dbo.RobotLegEvidence', N'U') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiCheckRuns')
            AND name=N'CK_PoiCheckRuns_PhotoRef' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteTestRuns')
            AND name=N'CK_RouteTestRuns_VerificationMethod' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Target' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%ROUTE_TEST%')
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
            AND name=N'CK_RouteRobotTestRuns_Status' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
            AND name=N'CK_RouteRobotTestRuns_CurrentLegIndex' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRobotTestLegs')
            AND name=N'CK_RouteRobotTestLegs_Status' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRobotTestLegs')
            AND name=N'CK_RouteRobotTestLegs_LegIndex' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotLegEvidence')
            AND name=N'CK_RobotLegEvidence_Source' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
            AND name=N'IX_RouteRobotTestRuns_Revision')
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
            AND name=N'UX_RouteRobotTestRuns_OpenRobot' AND has_filter=1 AND is_unique=1)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RouteRobotTestLegs')
            AND name=N'UQ_RouteRobotTestLegs_RunLeg' AND is_unique=1)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RouteRobotTestLegs')
            AND name=N'UX_RouteRobotTestLegs_RobotCommand' AND has_filter=1 AND is_unique=1)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotLegEvidence')
            AND name=N'UQ_RobotLegEvidence_RobotCommand' AND is_unique=1)
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotLegEvidence')
            AND name=N'IX_RobotLegEvidence_MapLeg')
        THROW 51341, 'The trusted v1.34 route robot test tables, POI check photo column, constraints and indexes are required.', 1;

    IF @version = N'1.33'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.34';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
