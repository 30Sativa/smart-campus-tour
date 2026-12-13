-- Maps flow after scan & initial pose from web (v1.36):
--   1. dbo.MappingSessions: ReassignRobotAfterSave (BIT NOT NULL DEFAULT 0),
--      ReplacedMapVersionId (UNIQUEIDENTIFIER NULL, FK -> dbo.MapVersions(Id)).
--   2. dbo.RobotCommands: allow Kind = 'SetInitialPose' with Purpose = 'NAV',
--      MapKey/FrameId/X/Y/Yaw NOT NULL, no Tour/Leg/Target/MapVersion/MappingSession/AcceptBy.
-- Rerunning on v1.36 only verifies.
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
    IF ISNULL(@version, N'') NOT IN (N'1.35', N'1.36')
        THROW 51360, 'Expected a v1.35 schema before the v1.36 maps flow and initial pose patch.', 1;

    IF @version = N'1.35'
    BEGIN
        -- 1. dbo.MappingSessions columns for auto-reassign after rescan of unchecked map
        IF COL_LENGTH(N'dbo.MappingSessions', N'ReassignRobotAfterSave') IS NULL
            ALTER TABLE dbo.MappingSessions
                ADD ReassignRobotAfterSave BIT NOT NULL
                    CONSTRAINT DF_MappingSessions_ReassignRobotAfterSave DEFAULT (0);
        IF COL_LENGTH(N'dbo.MappingSessions', N'ReplacedMapVersionId') IS NULL
            ALTER TABLE dbo.MappingSessions
                ADD ReplacedMapVersionId UNIQUEIDENTIFIER NULL;
        IF OBJECT_ID(N'dbo.FK_MappingSessions_ReplacedMapVersionId', N'F') IS NULL
            EXEC sys.sp_executesql N'ALTER TABLE dbo.MappingSessions WITH CHECK ADD CONSTRAINT FK_MappingSessions_ReplacedMapVersionId FOREIGN KEY (ReplacedMapVersionId) REFERENCES dbo.MapVersions(Id);';

        -- 2. dbo.RobotCommands constraints for SetInitialPose
        IF OBJECT_ID(N'dbo.CK_RobotCommands_Kind', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Kind;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_Kind CHECK (Kind IN (''GoTo'',''Cancel'',''LoadMap'',''StartMapping'',''StopMapping'',''StartNav'',''StopNav'',''SetInitialPose''));';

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
                AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL)
             OR (Kind = ''SetInitialPose'' AND Purpose = ''NAV'' AND MappingSessionId IS NULL
                AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
                AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NULL));';

        IF OBJECT_ID(N'dbo.CK_RobotCommands_IsOpen', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_IsOpen;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_IsOpen CHECK (IsOpen = CASE
            WHEN Kind = ''GoTo'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'',''UNKNOWN'') THEN 1
            WHEN Kind = ''Cancel'' AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'') THEN 1
            WHEN Kind IN (''LoadMap'',''StartMapping'',''StopMapping'',''StartNav'',''StopNav'',''SetInitialPose'') AND State IN (''PENDING'',''DELIVERED'',''ACCEPTED'') THEN 1
            ELSE 0 END);';

        IF OBJECT_ID(N'dbo.CK_RobotCommands_Delivery', N'C') IS NOT NULL
            ALTER TABLE dbo.RobotCommands DROP CONSTRAINT CK_RobotCommands_Delivery;
        EXEC sys.sp_executesql N'ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT CK_RobotCommands_Delivery CHECK
            ((State IN (''PENDING'',''EXPIRED'') AND DeliveredStreamId IS NULL AND DeliveredAt IS NULL)
             OR (Kind IN (''LoadMap'',''StartMapping'',''StopMapping'',''StartNav'',''StopNav'',''SetInitialPose'') AND State = ''CANCELLED'' AND ((DeliveredStreamId IS NULL AND DeliveredAt IS NULL) OR (DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL)))
             OR (State NOT IN (''PENDING'',''EXPIRED'') AND DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL));';
    END;

    -- Post-checks (run on both upgraded and already-v1.36 databases).
    IF COL_LENGTH(N'dbo.MappingSessions', N'ReassignRobotAfterSave') IS NULL
        OR COL_LENGTH(N'dbo.MappingSessions', N'ReplacedMapVersionId') IS NULL
        OR NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.MappingSessions')
            AND name=N'FK_MappingSessions_ReplacedMapVersionId' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Kind' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Target' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_IsOpen' AND is_disabled=0 AND is_not_trusted=0)
        OR NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
            AND name=N'CK_RobotCommands_Delivery' AND is_disabled=0 AND is_not_trusted=0)
        THROW 51361, 'The trusted v1.36 MappingSessions and RobotCommands columns/constraints are required.', 1;

    IF @version = N'1.35'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.36';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
