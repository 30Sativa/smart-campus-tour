-- SQLCMD input: SchemaHash is the current v1.43 snapshot hash; prior hashes are used only for controlled upgrades.
-- Upgrade paths preserve the original bootstrap hash and advance only CampusTourSchemaVersion.
SET NOCOUNT ON;
DECLARE @hash nvarchar(64) = (
    SELECT CONVERT(nvarchar(64), value) FROM sys.extended_properties
    WHERE class = 0 AND name = N'CampusTourBootstrapHash');
DECLARE @current nvarchar(64) = N'$(SchemaHash)';
DECLARE @v15 nvarchar(64) = N'$(SchemaHashV15)';
DECLARE @v14 nvarchar(64) = N'$(SchemaHashV14)';
DECLARE @v16 nvarchar(64) = N'$(SchemaHashV16)';
DECLARE @v17 nvarchar(64) = N'$(SchemaHashV17)';
DECLARE @v18 nvarchar(64) = N'$(SchemaHashV18)';
DECLARE @v110 nvarchar(64) = N'$(SchemaHashV110)';
DECLARE @v111 nvarchar(64) = N'$(SchemaHashV111)';
DECLARE @v112 nvarchar(64) = N'$(SchemaHashV112)';
DECLARE @v142 nvarchar(64) = N'$(SchemaHashV142)';
DECLARE @v141 nvarchar(64) = N'$(SchemaHashV141)';
DECLARE @v140 nvarchar(64) = N'$(SchemaHashV140)';
DECLARE @v139 nvarchar(64) = N'$(SchemaHashV139)';
DECLARE @v138 nvarchar(64) = N'$(SchemaHashV138)';
DECLARE @v137 nvarchar(64) = N'$(SchemaHashV137)';
DECLARE @v136 nvarchar(64) = N'$(SchemaHashV136)';
DECLARE @v135 nvarchar(64) = N'$(SchemaHashV135)';
DECLARE @v134 nvarchar(64) = N'$(SchemaHashV134)';
DECLARE @v133 nvarchar(64) = N'$(SchemaHashV133)';
DECLARE @v132 nvarchar(64) = N'$(SchemaHashV132)';
DECLARE @v131 nvarchar(64) = N'$(SchemaHashV131)';
DECLARE @v130 nvarchar(64) = N'$(SchemaHashV130)';
DECLARE @v129 nvarchar(64) = N'$(SchemaHashV129)';
DECLARE @v128 nvarchar(64) = N'$(SchemaHashV128)';
DECLARE @v127 nvarchar(64) = N'$(SchemaHashV127)';
DECLARE @v126 nvarchar(64) = N'$(SchemaHashV126)';
DECLARE @v125 nvarchar(64) = N'$(SchemaHashV125)';
DECLARE @v124 nvarchar(64) = N'$(SchemaHashV124)';
DECLARE @v123 nvarchar(64) = N'$(SchemaHashV123)';
DECLARE @v122 nvarchar(64) = N'$(SchemaHashV122)';
DECLARE @v121 nvarchar(64) = N'$(SchemaHashV121)';
DECLARE @v120 nvarchar(64) = N'$(SchemaHashV120)';
DECLARE @v119 nvarchar(64) = N'$(SchemaHashV119)';
DECLARE @v118 nvarchar(64) = N'$(SchemaHashV118)';
DECLARE @v117 nvarchar(64) = N'$(SchemaHashV117)';
DECLARE @v116 nvarchar(64) = N'$(SchemaHashV116)';
DECLARE @v115 nvarchar(64) = N'$(SchemaHashV115)';
DECLARE @v114 nvarchar(64) = N'$(SchemaHashV114)';
DECLARE @v113 nvarchar(64) = N'$(SchemaHashV113)';
DECLARE @v19 nvarchar(64) = N'$(SchemaHashV19)';
DECLARE @schemaVersion nvarchar(32) = (
    SELECT CONVERT(nvarchar(32), value) FROM sys.extended_properties
    WHERE class = 0 AND name = N'CampusTourSchemaVersion');
DECLARE @v14ObjectsPresent bit = CASE WHEN
    OBJECT_ID(N'dbo.MapVersions', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.MapDeploymentChecks', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.PoiProposals', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.PoiProposalRevisions', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.PoiVerificationRecords', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.RouteRevisions', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.RouteTestRuns', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.RosterEmailChangeRequests', N'U') IS NOT NULL AND
    COL_LENGTH(N'dbo.Pois', N'RowVersion') IS NOT NULL AND
    COL_LENGTH(N'dbo.Routes', N'AuthoringMode') IS NOT NULL AND
    COL_LENGTH(N'dbo.RosterRows', N'ParticipationState') IS NOT NULL AND
    COL_LENGTH(N'dbo.BrowserSessions', N'DeviceTokenHash') IS NOT NULL
    THEN 1 ELSE 0 END;
DECLARE @v15ObjectsPresent bit = CASE WHEN @v14ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'FirstAcceptedSyncAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'FirstAcceptedMapKey') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'FirstAcceptedFrameId') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints
        WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'CK_Robots_FirstAcceptedSync_Complete')
    THEN 1 ELSE 0 END;
DECLARE @v16ObjectsPresent bit = CASE WHEN @v15ObjectsPresent = 1 AND
    EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.Robots') AND name=N'CredentialHash' AND is_nullable=1) AND
    COL_LENGTH(N'dbo.Robots', N'CredentialIssuedAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'CredentialIssuedByUserId') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'CredentialHint') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'CredentialRevokedAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'CredentialRevokedByUserId') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'CK_Robots_CredentialIssueMetadata') AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'CK_Robots_CredentialRevocationMetadata') AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'FK_Robots_CredentialIssuedByUserId') AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'FK_Robots_CredentialRevokedByUserId') AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.AuditLogs') AND name=N'UX_AuditLogs_RobotCredentialRequest' AND is_unique=1)
    THEN 1 ELSE 0 END;
DECLARE @knownPriorHash bit = CASE WHEN @hash IN (
    @v18,
    @v19,
    @v110,
    @v111,
    @v112,
    @v113,
    @v114,
    @v115,
    @v116,
    @v117,
    @v142,
    @v141,
    @v140,
    @v139,
    @v138,
    @v137,
    @v136,
    @v135,
    @v134,
    @v133,
    @v132,
    @v131,
    @v130,
    @v129,
    @v128,
    @v127,
    @v126,
    @v125,
    @v124,
    @v123,
    @v122,
    @v121,
    @v120,
    @v119,
    @v118,
    @v17,
    @v16,
    @v14,
    @v15,
    N'96d459f6b9570d6773bf31f880095d13e7800b76ef657843314d2a04e8d79d68',
    N'2762f3c0fbb080031bb841a6061ae73858b0c6e28f17307ebb63339ec5217b67',
    N'b34aa0c3369ce44c8fb09957b69a5b8edde648ae56063c0b29eaa664411daf43')
    THEN 1 ELSE 0 END;

DECLARE @v17ObjectsPresent bit = CASE WHEN @v16ObjectsPresent = 1 AND
    EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.PoiProposalRevisions') AND name=N'NarrationText' AND system_type_id=231 AND max_length=8000 AND is_nullable=1) AND
    EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.PoiProposalRevisions') AND name=N'FallbackVideoUrl' AND system_type_id=231 AND max_length=4096 AND is_nullable=1) AND
    EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.RouteRevisionStops') AND name=N'NarrationText' AND system_type_id=231 AND max_length=8000 AND is_nullable=1) AND
    EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.RouteRevisionStops') AND name=N'FallbackVideoUrl' AND system_type_id=231 AND max_length=4096 AND is_nullable=1) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiProposalRevisions') AND name=N'CK_PoiProposalRevisions_FallbackVideoHttps' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRevisionStops') AND name=N'CK_RouteRevisionStops_FallbackVideoHttps' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v18ObjectsPresent bit = CASE WHEN @v17ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'AssignedMapVersionId') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'MapAssignedAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'MapAssignedByUserId') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'CK_Robots_MapAssignment_Complete' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'FK_Robots_AssignedMapVersionId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'FK_Robots_MapAssignedByUserId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Robots') AND name=N'IX_Robots_AssignedMapVersionId')
    AND EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.AuditLogs') AND name=N'UX_AuditLogs_RobotMapAssignmentRequest' AND is_unique=1)
    THEN 1 ELSE 0 END;

DECLARE @v19ObjectsPresent bit = CASE WHEN @v18ObjectsPresent = 1 AND
    OBJECT_ID(N'dbo.TourRobotReservations', N'U') IS NOT NULL AND
    COL_LENGTH(N'dbo.Tours', N'RouteRevisionId') IS NOT NULL AND
    COL_LENGTH(N'dbo.Tours', N'OperatorUserId') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Tours') AND name=N'CK_Tours_VersionedTarget_Complete' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.Tours') AND name=N'FK_Tours_RouteRevisionId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.Tours') AND name=N'FK_Tours_OperatorUserId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.TourRobotReservations') AND name=N'UX_TourRobotReservations_ActiveTour' AND is_unique=1)
    THEN 1 ELSE 0 END;

DECLARE @v110ObjectsPresent bit = CASE WHEN @v19ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.RouteTestRuns', N'MeasurementBasis') IS NOT NULL AND
    COL_LENGTH(N'dbo.TourRobotReservations', N'ExpectedDurationSeconds') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteTestRuns') AND name=N'CK_RouteTestRuns_MeasurementBasis' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.TourRobotReservations') AND name=N'CK_TourRobotReservations_ExpectedDuration' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v111ObjectsPresent bit = CASE WHEN @v110ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.PoiProposals', N'SourcePoiId') IS NOT NULL AND
    COL_LENGTH(N'dbo.PoiVerificationRecords', N'VerificationMethod') IS NOT NULL AND
    OBJECT_ID(N'dbo.PoiImportReceipts', N'U') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiProposals') AND name=N'UX_PoiProposals_Source' AND is_unique=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiImportReceipts') AND name=N'UX_PoiImportReceipts_MapFile' AND is_unique=1) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiVerificationRecords') AND name=N'CK_PoiVerificationRecords_MethodEvidence' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v112ObjectsPresent bit = CASE WHEN @v111ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'AssignedAreaKey') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'DeactivatedAt') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Robots') AND name=N'UX_Robots_AssignedArea' AND is_unique=1) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'CK_Robots_AssignedArea_Complete' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots') AND name=N'CK_Robots_Deactivation_Complete' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v113ObjectsPresent bit = CASE WHEN @v112ObjectsPresent = 1 AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MapVersions') AND name=N'UX_MapVersions_Area_PackageSha256' AND is_unique=1)
    THEN 1 ELSE 0 END;

DECLARE @v114ObjectsPresent bit = CASE WHEN @v113ObjectsPresent = 1 AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name IN (N'UX_RobotCommands_OneOpenGoTo', N'UX_RobotCommands_OneOpenPrimary') AND is_unique=1 AND has_filter=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneOpenCancelPerLeg' AND is_unique=1 AND has_filter=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'UX_RobotCommands_OneGoToPerLeg' AND is_unique=1 AND has_filter=1) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'CK_RobotCommands_IsOpen' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.Tours') AND name=N'CurrentRevisionStopId' AND is_nullable=1) AND
    EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.Tours') AND name=N'LastArrivedRevisionStopId' AND is_nullable=1) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Tours') AND name=N'CK_Tours_StopColumns_ByTarget' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v115ObjectsPresent bit = CASE WHEN @v114ObjectsPresent = 1 AND
    EXISTS (SELECT 1 FROM sys.check_constraints
        WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands') AND name=N'CK_RobotCommands_Outcome'
          AND is_disabled=0 AND is_not_trusted=0
          AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(definition), N'[', N''), N']', N''), N' ', N''), CHAR(13), N''), CHAR(10), N'') LIKE N'%outcomeisnotnull%')
    THEN 1 ELSE 0 END;

DECLARE @v116ObjectsPresent bit = CASE WHEN @v115ObjectsPresent = 1 AND
    OBJECT_ID(N'dbo.TourScheduleBlocks', N'U') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.TourScheduleBlocks')
        AND name=N'UX_TourScheduleBlocks_Active' AND is_unique=1 AND has_filter=1) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.TourScheduleBlocks')
        AND name=N'CK_TourScheduleBlocks_Removal_Complete' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

-- v1.17 (ADR-0047): the reservation release CHECK lets the system release a hold without a user.
DECLARE @v117ObjectsPresent bit = CASE WHEN @v116ObjectsPresent = 1 AND
    OBJECT_ID(N'dbo.CK_TourRobotReservations_Release_Complete', N'C') IS NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.TourRobotReservations')
        AND name=N'CK_TourRobotReservations_Release_Actor' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

-- v1.18 (ADR-0048): Tour capacity and the EXPIRED state of roster rows and email-change requests.
DECLARE @v118ObjectsPresent bit = CASE WHEN @v117ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Tours', N'Capacity') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Tours')
        AND name=N'CK_Tours_Capacity' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RosterRows')
        AND name=N'CK_RosterRows_ParticipationState' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%EXPIRED%') AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RosterEmailChangeRequests')
        AND name=N'CK_RosterEmailChangeRequests_State' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%EXPIRED%')
    THEN 1 ELSE 0 END;

-- v1.19 (ADR-0050): a Tour marked short notice.
DECLARE @v119ObjectsPresent bit = CASE WHEN @v118ObjectsPresent = 1 AND
    EXISTS (SELECT 1 FROM sys.columns c JOIN sys.default_constraints d ON d.object_id = c.default_object_id
        WHERE c.object_id=OBJECT_ID(N'dbo.Tours') AND c.name=N'IsShortNotice' AND c.is_nullable=0 AND d.name=N'DF_Tours_IsShortNotice')
    THEN 1 ELSE 0 END;

-- v1.20 (ADR-0051): Staff soft-discard of a never-passed POI proposal.
DECLARE @v120ObjectsPresent bit = CASE WHEN @v119ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.PoiProposals', N'DiscardedAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.PoiProposals', N'DiscardedByUserId') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.PoiProposals')
        AND name=N'FK_PoiProposals_DiscardedByUserId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiProposals')
        AND name=N'CK_PoiProposals_Discard_Complete' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

-- v1.21 (ADR-0041): Technical Staff retire a map version; nothing is deleted.
DECLARE @v121ObjectsPresent bit = CASE WHEN @v120ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.MapVersions', N'RetiredAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.MapVersions', N'RetiredByUserId') IS NOT NULL AND
    COL_LENGTH(N'dbo.MapVersions', N'RetirementReason') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersions')
        AND name=N'FK_MapVersions_RetiredByUserId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersions')
        AND name=N'CK_MapVersions_Retirement_Complete' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

-- v1.22 (ADR-0060): Staff approve a POI narration revision before a route stop can pin it.
DECLARE @v122ObjectsPresent bit = CASE WHEN @v121ObjectsPresent = 1 AND
    OBJECT_ID(N'dbo.PoiNarrationRevisions', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.PoiNarrationRequestReceipts', N'U') IS NOT NULL AND
    COL_LENGTH(N'dbo.RouteRevisionStops', N'NarrationRevisionId') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRevisionStops')
        AND name=N'FK_RouteRevisionStops_NarrationRevisionId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiNarrationRevisions')
        AND name=N'CK_PoiNarrationRevisions_Approval' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiNarrationRevisions')
        AND name=N'CK_PoiNarrationRevisions_NotSelfApproved' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiNarrationRevisions')
        AND name=N'CK_PoiNarrationRevisions_State' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiNarrationRevisions')
        AND name=N'UX_PoiNarrationRevisions_Draft' AND is_unique=1 AND has_filter=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiNarrationRevisions')
        AND name=N'UX_PoiNarrationRevisions_Approved' AND is_unique=1 AND has_filter=1)
    THEN 1 ELSE 0 END;

-- v1.23 (ADR-0062): Staff retire a POI; nothing is deleted.
DECLARE @v123ObjectsPresent bit = CASE WHEN @v122ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.PoiProposals', N'RetiredAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.PoiProposals', N'RetiredByUserId') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.PoiProposals')
        AND name=N'FK_PoiProposals_RetiredByUserId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiProposals')
        AND name=N'CK_PoiProposals_Retirement_Complete' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

-- v1.24 (ADR-0064): an account's own avatar picture.
DECLARE @v124ObjectsPresent bit = CASE WHEN @v123ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Users', N'AvatarUrl') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Users')
        AND name=N'CK_Users_AvatarUrlHttps' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

-- v1.25 (ADR-0065): Viewers vote for the next POI at each stop.
DECLARE @v125ObjectsPresent bit = CASE WHEN @v124ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.RouteRevisions', N'ViewerChoosesNextStop') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.default_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRevisions')
        AND name=N'DF_RouteRevisions_ViewerChoosesNextStop') AND
    COL_LENGTH(N'dbo.RouteTestRuns', N'TraversedStopIdsJson') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteTestRuns')
        AND name=N'CK_RouteTestRuns_TraversedStopIdsJson' AND is_disabled=0 AND is_not_trusted=0) AND
    OBJECT_ID(N'dbo.TourStopVisits', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.TourStopVotes', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.TourStopLocks', N'U') IS NOT NULL AND
    (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id IN (OBJECT_ID(N'dbo.TourStopVisits'),
        OBJECT_ID(N'dbo.TourStopVotes'), OBJECT_ID(N'dbo.TourStopLocks')) AND is_disabled=0 AND is_not_trusted=0) = 10 AND
    (SELECT COUNT(*) FROM sys.foreign_keys WHERE parent_object_id IN (OBJECT_ID(N'dbo.TourStopVisits'),
        OBJECT_ID(N'dbo.TourStopVotes'), OBJECT_ID(N'dbo.TourStopLocks')) AND is_disabled=0 AND is_not_trusted=0) = 11 AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.TourStopVisits')
        AND name=N'UQ_TourStopVisits_TourStop' AND is_unique=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.TourStopVotes')
        AND name=N'UQ_TourStopVotes_VisitRow' AND is_unique=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.TourStopLocks')
        AND name=N'UX_TourStopLocks_Active' AND is_unique=1 AND has_filter=1)
    THEN 1 ELSE 0 END;

DECLARE @v126ObjectsPresent bit = CASE WHEN @v125ObjectsPresent = 1 AND
    EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.TourOperatorPresence')
        AND name=N'LastSeenAt' AND system_type_id=43 AND scale=3 AND is_nullable=1) AND
    EXISTS (SELECT 1 FROM sys.key_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.TourOperatorPresence')
        AND name=N'PK_TourOperatorPresence' AND type='PK') AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.TourOperatorPresence')
        AND name=N'FK_TourOperatorPresence_TourId' AND referenced_object_id=OBJECT_ID(N'dbo.Tours') AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;
DECLARE @v127ObjectsPresent bit = CASE WHEN @v126ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.MapDeploymentChecks', N'EvidencePhotoUrlsJson') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MapDeploymentChecks')
        AND name=N'CK_MapDeploymentChecks_EvidencePhotoUrlsJson' AND is_disabled=0 AND is_not_trusted=0) AND
    COL_LENGTH(N'dbo.PoiVerificationRecords', N'EvidencePhotoUrlsJson') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiVerificationRecords')
        AND name=N'CK_PoiVerificationRecords_EvidencePhotoUrlsJson' AND is_disabled=0 AND is_not_trusted=0) AND
    COL_LENGTH(N'dbo.RouteTestRuns', N'EvidencePhotoUrlsJson') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteTestRuns')
        AND name=N'CK_RouteTestRuns_EvidencePhotoUrlsJson' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v128ObjectsPresent bit = CASE WHEN @v127ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.RobotCommands', N'Purpose') IS NOT NULL AND
    COL_LENGTH(N'dbo.RobotCommands', N'MapVersionId') IS NOT NULL AND
    COL_LENGTH(N'dbo.RobotCommands', N'PackageSha256') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'CK_RobotCommands_PurposeTour' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'UX_RobotCommands_OneOpenPrimary' AND is_unique=1 AND has_filter=1) AND
    OBJECT_ID(N'dbo.RobotMapLoads', N'U') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotMapLoads')
        AND name=N'CK_RobotMapLoads_Loaded' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotMapLoads')
        AND name=N'CK_RobotMapLoads_Error' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v129ObjectsPresent bit = CASE WHEN @v128ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.RobotCommands', N'MappingSessionId') IS NOT NULL AND
    COL_LENGTH(N'dbo.RobotCommands', N'Kind') = 20 AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'CK_RobotCommands_Kind' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%StartMapping%') AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'FK_RobotCommands_MappingSessionId' AND is_disabled=0 AND is_not_trusted=0) AND
    OBJECT_ID(N'dbo.MappingSessions', N'U') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MappingSessions')
        AND name=N'CK_MappingSessions_State' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MappingSessions')
        AND name=N'CK_MappingSessions_End' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MappingSessions')
        AND name=N'UX_MappingSessions_ActiveRobot' AND is_unique=1 AND has_filter=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MappingSessions')
        AND name=N'UX_MappingSessions_ActiveArea' AND is_unique=1 AND has_filter=1) AND
    COL_LENGTH(N'dbo.MapVersions', N'Source') IS NOT NULL AND
    COL_LENGTH(N'dbo.MapVersions', N'SourceMapVersionId') IS NOT NULL AND
    COL_LENGTH(N'dbo.MapVersions', N'ScannedByRobotId') IS NOT NULL AND
    COL_LENGTH(N'dbo.MapVersions', N'ScanStartedAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.MapVersions', N'ScanEndedAt') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersions')
        AND name=N'CK_MapVersions_Source' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersions')
        AND name=N'CK_MapVersions_SourceDetail' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v130ObjectsPresent bit = CASE WHEN @v129ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'LastHostId') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'LastHostname') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'HostSeenAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'HostMovedToRobotId') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'HostMovedAt') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.Robots')
        AND name=N'FK_Robots_HostMovedToRobotId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots')
        AND name=N'CK_Robots_HostMoved_Complete' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Robots')
        AND name=N'IX_Robots_LastHostId' AND has_filter=1)
    THEN 1 ELSE 0 END;

DECLARE @v131ObjectsPresent bit = CASE WHEN @v130ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.MappingSessions', N'FirstPreviewAt') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MappingSessions')
        AND name=N'CK_MappingSessions_FirstPreview' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v132ObjectsPresent bit = CASE WHEN @v131ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'NavActive') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'NavChangedAt') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'LastNavErrorCode') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'LastNavErrorMessage') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'LastNavErrorAt') IS NOT NULL AND
    OBJECT_ID(N'dbo.PoiCheckRuns', N'U') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'UX_RobotCommands_OneOpenCancelPerTarget' AND has_filter=1 AND is_unique=1)
    THEN 1 ELSE 0 END;

DECLARE @v133ObjectsPresent bit = CASE WHEN @v132ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'BridgeCommit') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'BridgeBuild') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'BridgeSeenAt') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Robots')
        AND name=N'CK_Robots_BridgeVersion' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v134ObjectsPresent bit = CASE WHEN @v133ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.PoiCheckRuns', N'PhotoRef') IS NOT NULL AND
    COL_LENGTH(N'dbo.RouteTestRuns', N'VerificationMethod') IS NOT NULL AND
    OBJECT_ID(N'dbo.RouteRobotTestRuns', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.RouteRobotTestLegs', N'U') IS NOT NULL AND
    OBJECT_ID(N'dbo.RobotLegEvidence', N'U') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PoiCheckRuns')
        AND name=N'CK_PoiCheckRuns_PhotoRef' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteTestRuns')
        AND name=N'CK_RouteTestRuns_VerificationMethod' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'CK_RobotCommands_Target' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%ROUTE_TEST%') AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotLegEvidence')
        AND name=N'CK_RobotLegEvidence_Source' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
        AND name=N'UX_RouteRobotTestRuns_OpenRobot' AND has_filter=1 AND is_unique=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RouteRobotTestLegs')
        AND name=N'UX_RouteRobotTestLegs_RobotCommand' AND has_filter=1 AND is_unique=1) AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RobotLegEvidence')
        AND name=N'UQ_RobotLegEvidence_RobotCommand' AND is_unique=1)
    THEN 1 ELSE 0 END;

DECLARE @v135ObjectsPresent bit = CASE WHEN
    @v134ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.MapAreas', N'ActiveVersionIdAtRetire') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.MapAreas')
        AND name=N'FK_MapAreas_ActiveVersionIdAtRetire' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v136ObjectsPresent bit = CASE WHEN
    @v135ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.MappingSessions', N'ReassignRobotAfterSave') IS NOT NULL AND
    COL_LENGTH(N'dbo.MappingSessions', N'ReplacedMapVersionId') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.MappingSessions')
        AND name=N'FK_MappingSessions_ReplacedMapVersionId' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'CK_RobotCommands_Kind' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%SetInitialPose%') AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'CK_RobotCommands_Target' AND is_disabled=0 AND is_not_trusted=0 AND definition LIKE N'%SetInitialPose%') AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'CK_RobotCommands_IsOpen' AND is_disabled=0 AND is_not_trusted=0) AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RobotCommands')
        AND name=N'CK_RobotCommands_Delivery' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v137ObjectsPresent bit = CASE WHEN
    @v136ObjectsPresent = 1 AND
    OBJECT_ID(N'dbo.MapVersionModels', N'U') IS NOT NULL AND
    (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersionModels')
        AND name IN (N'CK_MapVersionModels_Url', N'CK_MapVersionModels_Size', N'CK_MapVersionModels_Fit', N'CK_MapVersionModels_Removed')
        AND is_disabled=0 AND is_not_trusted=0) = 4 AND
    EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MapVersionModels')
        AND name=N'UX_MapVersionModels_ActiveVersion' AND has_filter=1 AND is_unique=1)
    THEN 1 ELSE 0 END;

DECLARE @v138ObjectsPresent bit = CASE WHEN @v137ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'LastInitialPoseAt') IS NOT NULL
    THEN 1 ELSE 0 END;

DECLARE @v139ObjectsPresent bit = CASE WHEN @v138ObjectsPresent = 1 AND
    OBJECT_ID(N'dbo.RouteRevisionReturns', N'U') IS NOT NULL AND
    COL_LENGTH(N'dbo.RouteRevisionReturns', N'ReturnReason') IS NOT NULL AND
    OBJECT_ID(N'dbo.DeleteVersionedRoute', N'P') IS NOT NULL AND
    OBJECT_ID(N'dbo.DeletePoiProposal', N'P') IS NOT NULL
    THEN 1 ELSE 0 END;

DECLARE @v140ObjectsPresent bit = CASE WHEN @v139ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'LastSavedPoseJson') IS NOT NULL AND
    COL_LENGTH(N'dbo.Robots', N'LastSavedPoseAt') IS NOT NULL
    THEN 1 ELSE 0 END;

DECLARE @v141ObjectsPresent bit = CASE WHEN @v140ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.RouteRobotTestRuns', N'AbortReason') IS NOT NULL AND
    COL_LENGTH(N'dbo.RouteRobotTestLegs', N'FailureCode') IS NOT NULL AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
        AND name=N'CK_RouteRobotTestRuns_Status' AND is_disabled=0 AND is_not_trusted=0
        AND definition LIKE N'%''Aborted''%') AND
    EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.RouteRobotTestRuns')
        AND name=N'CK_RouteRobotTestRuns_AbortReason' AND is_disabled=0 AND is_not_trusted=0)
    THEN 1 ELSE 0 END;

DECLARE @v142ObjectsPresent bit = CASE WHEN @v141ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.Robots', N'ConfigVersion') IS NOT NULL AND
    OBJECT_ID(N'dbo.CK_Robots_ConfigVersion', N'C') IS NOT NULL
    THEN 1 ELSE 0 END;

DECLARE @v143ObjectsPresent bit = CASE WHEN @v142ObjectsPresent = 1 AND
    COL_LENGTH(N'dbo.MapVersionModels', N'Z0') IS NOT NULL
    THEN 1 ELSE 0 END;

IF @schemaVersion = N'1.43' AND @v143ObjectsPresent = 1 AND (@hash = @current OR @knownPriorHash = 1)
    SELECT 'READY';
ELSE IF @schemaVersion = N'1.43'
    THROW 51001, 'Database schema version marker is 1.43 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.42' AND @v142ObjectsPresent = 1 AND (@hash = @v142 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.42'
    THROW 51001, 'Database schema version marker is 1.42 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.41' AND @v141ObjectsPresent = 1 AND (@hash = @v141 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.41'
    THROW 51001, 'Database schema version marker is 1.41 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.40' AND @v140ObjectsPresent = 1 AND (@hash = @v140 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.40'
    THROW 51001, 'Database schema version marker is 1.40 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.39' AND @v139ObjectsPresent = 1 AND (@hash = @v139 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.39'
    THROW 51001, 'Database schema version marker is 1.39 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.38' AND @v138ObjectsPresent = 1 AND (@hash = @v138 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.38'
    THROW 51001, 'Database schema version marker is 1.38 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.37' AND @v137ObjectsPresent = 1 AND (@hash = @v137 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.37'
    THROW 51001, 'Database schema version marker is 1.37 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.36' AND @v136ObjectsPresent = 1 AND (@hash = @v136 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.36'
    THROW 51001, 'Database schema version marker is 1.36 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.35' AND @v135ObjectsPresent = 1 AND (@hash = @v135 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.35'
    THROW 51001, 'Database schema version marker is 1.35 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.34' AND @v134ObjectsPresent = 1 AND (@hash = @v134 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.34'
    THROW 51001, 'Database schema version marker is 1.34 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.33' AND @v133ObjectsPresent = 1 AND (@hash = @v133 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.33'
    THROW 51001, 'Database schema version marker is 1.33 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.32' AND @v132ObjectsPresent = 1 AND (@hash = @v132 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.32'
    THROW 51001, 'Database schema version marker is 1.32 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.31' AND @v131ObjectsPresent = 1 AND (@hash = @v131 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.31'
    THROW 51001, 'Database schema version marker is 1.31 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.30' AND @v130ObjectsPresent = 1 AND (@hash = @v130 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.30'
    THROW 51001, 'Database schema version marker is 1.30 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.29' AND @v129ObjectsPresent = 1 AND (@hash = @v129 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.29'
    THROW 51001, 'Database schema version marker is 1.29 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.28' AND @v128ObjectsPresent = 1 AND (@hash = @v128 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.28'
    THROW 51001, 'Database schema version marker is 1.28 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.27' AND @v127ObjectsPresent = 1 AND (@hash = @v127 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.27'
    THROW 51001, 'Database schema version marker is 1.27 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.26' AND @v126ObjectsPresent = 1 AND (@hash = @v126 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.26'
    THROW 51001, 'Database schema version marker is 1.26 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.25' AND @v125ObjectsPresent = 1 AND (@hash = @v125 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.25'
    THROW 51001, 'Database schema version marker is 1.25 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.24' AND @v124ObjectsPresent = 1 AND (@hash = @v124 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.24'
    THROW 51001, 'Database schema version marker is 1.24 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.23' AND @v123ObjectsPresent = 1 AND (@hash = @v123 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.23'
    THROW 51001, 'Database schema version marker is 1.23 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.22' AND @v122ObjectsPresent = 1 AND (@hash = @v122 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.22'
    THROW 51001, 'Database schema version marker is 1.22 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.21' AND @v121ObjectsPresent = 1 AND (@hash = @v121 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.21'
    THROW 51001, 'Database schema version marker is 1.21 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.20' AND @v120ObjectsPresent = 1 AND (@hash = @v120 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.20'
    THROW 51001, 'Database schema version marker is 1.20 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.19' AND @v119ObjectsPresent = 1 AND (@hash = @v119 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.19'
    THROW 51001, 'Database schema version marker is 1.19 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.18' AND @v118ObjectsPresent = 1 AND (@hash = @v118 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.18'
    THROW 51001, 'Database schema version marker is 1.18 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.17' AND @v117ObjectsPresent = 1 AND (@hash = @v117 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.17'
    THROW 51001, 'Database schema version marker is 1.17 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.16' AND @v116ObjectsPresent = 1 AND (@hash = @v116 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.16'
    THROW 51001, 'Database schema version marker is 1.16 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.15' AND @v115ObjectsPresent = 1 AND (@hash = @v115 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.15'
    THROW 51001, 'Database schema version marker is 1.15 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.14' AND @v114ObjectsPresent = 1 AND (@hash = @v114 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.14'
    THROW 51001, 'Database schema version marker is 1.14 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.13' AND @v113ObjectsPresent = 1 AND (@hash = @v113 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.13'
    THROW 51006, 'Database schema version marker is 1.13 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.12' AND @v112ObjectsPresent = 1 AND (@hash = @v112 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.12'
    THROW 51006, 'Database schema version marker is 1.12 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.11' AND @v111ObjectsPresent = 1 AND (@hash = @v111 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.11'
    THROW 51006, 'Database schema version marker is 1.11 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.10' AND @v110ObjectsPresent = 1 AND (@hash = @v110 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.10'
    THROW 51006, 'Database schema version marker is 1.10 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.9' AND @v19ObjectsPresent = 1 AND (@hash = @v19 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.9'
    THROW 51006, 'Database schema version marker is 1.9 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.8' AND @v18ObjectsPresent = 1 AND (@hash = @v18 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.8'
    THROW 51006, 'Database schema version marker is 1.8 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.7' AND @v17ObjectsPresent = 1 AND (@hash = @v17 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.7'
    THROW 51005, 'Database schema version marker is 1.7 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.6' AND @v16ObjectsPresent = 1 AND (@hash = @v16 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.6'
    THROW 51004, 'Database schema version marker is 1.6 but the snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.5' AND @v15ObjectsPresent = 1 AND (@hash = @v15 OR @knownPriorHash = 1)
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.5'
    THROW 51003, 'Database schema version marker is 1.5 but its snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @schemaVersion = N'1.4' AND @v14ObjectsPresent = 1 AND @knownPriorHash = 1
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @schemaVersion = N'1.4'
    THROW 51002, 'Database schema version marker is 1.4 but its prior snapshot marker or required structure is invalid; inspect and repair from a verified backup.', 1;
ELSE IF @hash IN (
    N'96d459f6b9570d6773bf31f880095d13e7800b76ef657843314d2a04e8d79d68',
    N'2762f3c0fbb080031bb841a6061ae73858b0c6e28f17307ebb63339ec5217b67',
    N'b34aa0c3369ce44c8fb09957b69a5b8edde648ae56063c0b29eaa664411daf43')
    SELECT 'UPGRADE_REQUIRED';
ELSE IF @hash IS NULL AND NOT EXISTS (SELECT 1 FROM sys.tables WHERE is_ms_shipped = 0)
    SELECT 'EMPTY';
ELSE
    THROW 51000, 'Existing database is unmarked or has a different schema snapshot. Review it manually; automatic migration is disabled.', 1;
