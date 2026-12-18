-- Business permissions for the implemented backend use cases; apply after the log role script.
-- Fleet Sync may stamp one accepted connection per credential rotation; branch writers remain deferred.
-- v1.14 (ADR-0042/0043): Tour runtime claims and releases robots and records command progress; a command's robot,
-- Tour, leg, kind and target are written once at INSERT and never updated, and commands are never deleted (ADR-0097
-- excepts only the scan commands of a finished session in an area being deleted).
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.Users TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.UserRoles TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.RefreshTokens TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.Pois TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.GroupRegistrations TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.RosterRows TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.Invitations TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.BrowserSessions TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE ON OBJECT::dbo.RosterEmailChangeRequests TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.Routes TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::dbo.RouteStops TO campus_tour_app;
GRANT SELECT, INSERT, UPDATE ON OBJECT::dbo.Tours TO campus_tour_app;
-- ADR-0073: presence never updates the Tour's concurrency token; no whole-table UPDATE or DELETE.
GRANT SELECT, INSERT ON OBJECT::dbo.TourOperatorPresence TO campus_tour_app;
GRANT UPDATE (LastSeenAt) ON OBJECT::dbo.TourOperatorPresence TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.TourRobotReservations TO campus_tour_app;
-- ADR-0043 D13 addendum: a Tour that ends shortens its hold to the end time; StartsAt, robot and durations stay as written.
GRANT UPDATE (EndsAt, ReleasedAt, ReleasedByUserId) ON OBJECT::dbo.TourRobotReservations TO campus_tour_app;
-- v1.16: Admin schedule blocks are removed by stamping RemovedAt/RemovedByUserId, never deleted.
GRANT SELECT, INSERT ON OBJECT::dbo.TourScheduleBlocks TO campus_tour_app;
GRANT UPDATE (RemovedAt, RemovedByUserId) ON OBJECT::dbo.TourScheduleBlocks TO campus_tour_app;
-- v1.20 (ADR-0051): Staff discard a never-passed POI proposal by stamping DiscardedAt/DiscardedByUserId; never deleted.
GRANT UPDATE (DiscardedAt, DiscardedByUserId) ON OBJECT::dbo.PoiProposals TO campus_tour_app;
-- v1.23 (ADR-0062): Staff retire or reactivate a POI by stamping or clearing RetiredAt/RetiredByUserId; never deleted.
GRANT UPDATE (RetiredAt, RetiredByUserId) ON OBJECT::dbo.PoiProposals TO campus_tour_app;
-- v1.21 (ADR-0041): Technical Staff retire or reopen a map version by stamping or clearing three columns; deleted only with
-- its whole area when nothing refers to it (ADR-0097).
GRANT UPDATE (RetiredAt, RetiredByUserId, RetirementReason) ON OBJECT::dbo.MapVersions TO campus_tour_app;
-- v1.22 (ADR-0060): Staff write POI narration drafts in place and approve or discard them by state; never deleted.
-- The proposal, number, author and creation time are written once at INSERT. Request receipts are append-only.
GRANT SELECT, INSERT ON OBJECT::dbo.PoiNarrationRevisions TO campus_tour_app;
GRANT UPDATE (NarrationText, FallbackVideoUrl, State, LastEditedByUserId, LastEditedAt, ApprovedByUserId, ApprovedAt)
    ON OBJECT::dbo.PoiNarrationRevisions TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.PoiNarrationRequestReceipts TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.PoiImportReceipts TO campus_tour_app;
GRANT SELECT ON OBJECT::dbo.RouteVariants TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.Robots TO campus_tour_app;
GRANT UPDATE (CredentialHash, CredentialIssuedAt, CredentialIssuedByUserId, CredentialHint,
    CredentialRevokedAt, CredentialRevokedByUserId, FirstAcceptedSyncAt, FirstAcceptedMapKey,
    FirstAcceptedFrameId, AssignedMapVersionId, MapAssignedAt, MapAssignedByUserId, AssignedAreaKey,
    DeactivatedAt, DeactivatedByUserId, DeactivationReason,
    CurrentTourId, LastAssignedAt, NeedsInspection, IsDispatchEnabled) ON OBJECT::dbo.Robots TO campus_tour_app;
-- ADR-0085: Technical Staff rename a robot at any time. RobotCode is the Fleet Sync identity and stays write-once.
GRANT UPDATE (DisplayName) ON OBJECT::dbo.Robots TO campus_tour_app;
-- v1.30: track the MiniPC host identity reported via Fleet Sync / diagnostics and host-moved indicators.
GRANT UPDATE (LastHostId, LastHostname, HostSeenAt, HostMovedToRobotId, HostMovedAt) ON OBJECT::dbo.Robots TO campus_tour_app;
-- v1.32: Nav2 StartNav/StopNav state on physical robots and PoiCheckRuns lifecycle (column-limited UPDATE, no DELETE).
GRANT UPDATE (NavActive, NavChangedAt, LastNavErrorCode, LastNavErrorMessage, LastNavErrorAt) ON OBJECT::dbo.Robots TO campus_tour_app;
-- v1.33 (ADR-0096 bridge version): fleet_bridge commit/build last reported by the robot (column-limited UPDATE).
GRANT UPDATE (BridgeCommit, BridgeBuild, BridgeSeenAt) ON OBJECT::dbo.Robots TO campus_tour_app;
-- v1.38 (ADR-0100): server time when AMCL last confirmed the web initial-pose request.
GRANT UPDATE (LastInitialPoseAt) ON OBJECT::dbo.Robots TO campus_tour_app;
-- v1.40 (ADR-0100 update): the last map pose the robot saved while navigation ran, cleared when its map changes.
GRANT UPDATE (LastSavedPoseJson, LastSavedPoseAt) ON OBJECT::dbo.Robots TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.PoiCheckRuns TO campus_tour_app;
GRANT UPDATE (Status, ArrivedX, ArrivedY, ArrivedYawDeg, DistanceErrorM, YawErrorDeg, FailureCode, FailureMessage,
    CameraConfirmedAt, CameraConfirmedByUserId, CameraNote, Result, FinishedAt) ON OBJECT::dbo.PoiCheckRuns TO campus_tour_app;
-- v1.34 (ADR-0095 POI check photo): the on-site photo URL is stored with the confirmation (column-limited UPDATE).
GRANT UPDATE (PhotoRef) ON OBJECT::dbo.PoiCheckRuns TO campus_tour_app;
-- v1.34 (ADR-0098 route test by robot): runs and legs move through their lifecycle by column-limited UPDATE; leg evidence
-- and RouteTestRuns.VerificationMethod are insert-only. Nothing here is deleted.
GRANT SELECT, INSERT ON OBJECT::dbo.RouteRobotTestRuns TO campus_tour_app;
GRANT UPDATE (Status, CurrentLegIndex, FailureCode, FailureMessage, FinishedAt, RouteTestRunId)
    ON OBJECT::dbo.RouteRobotTestRuns TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.RouteRobotTestLegs TO campus_tour_app;
GRANT UPDATE (RobotCommandId, Status, ArrivedX, ArrivedY, DistanceErrorM, StartedAt, FinishedAt)
    ON OBJECT::dbo.RouteRobotTestLegs TO campus_tour_app;
-- v1.41 (ADR-0098 update): why a run was stopped on a heavy failure, and each leg's own failure code (column-limited UPDATE).
GRANT UPDATE (AbortReason) ON OBJECT::dbo.RouteRobotTestRuns TO campus_tour_app;
GRANT UPDATE (FailureCode) ON OBJECT::dbo.RouteRobotTestLegs TO campus_tour_app;
-- v1.42 (ADR-0104): the configuration version the web compares; config handlers raise it, telemetry never writes it.
GRANT UPDATE (ConfigVersion) ON OBJECT::dbo.Robots TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.RobotLegEvidence TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.RobotCommands TO campus_tour_app;
GRANT UPDATE (State, IsOpen, Outcome, DeliveredAt, DeliveredStreamId, AcceptedAt, CompletedAt, ReasonCode,
    ResolvedByUserId, ResolvedAt, ResolutionNote) ON OBJECT::dbo.RobotCommands TO campus_tour_app;
-- v1.28 (ADR-0090): RobotMapLoads tracks robot self-loaded map state without bumping Robots.RowVersion; no DELETE.
GRANT SELECT, INSERT ON OBJECT::dbo.RobotMapLoads TO campus_tour_app;
GRANT UPDATE (LoadedMapVersionId, LoadedPackageSha256, MapLoadedAt, LastMapLoadErrorCode, LastMapLoadErrorAt, UpdatedAt)
    ON OBJECT::dbo.RobotMapLoads TO campus_tour_app;
-- v1.29 (ADR-0092): a MappingSession keeps its robot, area, starter, request and start time from INSERT; runtime links its
-- StartMapping command right after (the two rows point at each other, so the session row comes first), moves its state,
-- closes it, links the StopMapping command and result map and stamps the last preview.
-- Nothing is deleted except by an area delete (ADR-0097, below). RobotCommands.MappingSessionId and the MapVersions source
-- columns are insert-only (no new UPDATE).
GRANT SELECT, INSERT ON OBJECT::dbo.MappingSessions TO campus_tour_app;
GRANT UPDATE (State, EndedAt, EndReason, EndNote, ResultMapVersionId, StartCommandId, StopCommandId, LastPreviewAt)
    ON OBJECT::dbo.MappingSessions TO campus_tour_app;
-- v1.31: the first accepted preview frame stamps FirstPreviewAt once, in the same statement as LastPreviewAt.
GRANT UPDATE (FirstPreviewAt) ON OBJECT::dbo.MappingSessions TO campus_tour_app;
-- ADR-0097: Technical Staff delete a map area nothing refers to. The handler counts every reference under the area and
-- map-preparation locks first; it deletes only the area, its versions (package bytes are columns) and its finished scan
-- sessions with their StartMapping/StopMapping commands. Every other RobotCommand stays insert-only and is never deleted.
-- A backend-db-init image built before these four grants lacks them, so the schema-v1.33 tag is promoted again from a
-- build that carries them; the deployment smoke test refuses a tool without them (THROW 51012).
GRANT DELETE ON OBJECT::dbo.MapAreas TO campus_tour_app;
-- v1.35 (ADR-0097 update): remember the active version when retiring an area so restore reopens it first (column-limited UPDATE).
GRANT UPDATE (ActiveVersionIdAtRetire) ON OBJECT::dbo.MapAreas TO campus_tour_app;
GRANT DELETE ON OBJECT::dbo.MapVersions TO campus_tour_app;
GRANT DELETE ON OBJECT::dbo.MappingSessions TO campus_tour_app;
GRANT DELETE ON OBJECT::dbo.RobotCommands TO campus_tour_app;
-- v1.37 (ADR-0100): uploaded 3D models of a map version. A model keeps its file, fit and uploader from INSERT; replacing
-- or removing it only stamps RemovedAt/RemovedByUserId (column-limited UPDATE). DELETE is used only by the ADR-0097 area
-- delete, which removes the model rows of the versions it deletes.
GRANT SELECT, INSERT ON OBJECT::dbo.MapVersionModels TO campus_tour_app;
GRANT UPDATE (RemovedAt, RemovedByUserId) ON OBJECT::dbo.MapVersionModels TO campus_tour_app;
GRANT DELETE ON OBJECT::dbo.MapVersionModels TO campus_tour_app;
-- v1.39 (ADR-0102): a returned route revision is insert-only. Deleting a route with no Tour or a POI in no route goes
-- only through the two owner-chained procedures, which check the rule again; the runtime role gets no DELETE on the
-- route and POI tables, whose DENY UPDATE/DELETE stays.
GRANT SELECT, INSERT ON OBJECT::dbo.RouteRevisionReturns TO campus_tour_app;
GRANT EXECUTE ON OBJECT::dbo.DeleteVersionedRoute TO campus_tour_app;
GRANT EXECUTE ON OBJECT::dbo.DeletePoiProposal TO campus_tour_app;
-- v1.25 (ADR-0065): Viewers vote for the next POI. A stop visit, vote and lock keep their Tour, stop, voter, locker,
-- times and reasons from INSERT; runtime closes a ballot and records its choice, changes a vote's choice (NULL when a
-- lock clears it) and stamps an unlock. Nothing is deleted. RouteRevisions.ViewerChoosesNextStop and
-- RouteTestRuns.TraversedStopIdsJson stay insert-only under the existing DENY UPDATE on those tables.
GRANT SELECT, INSERT ON OBJECT::dbo.TourStopVisits TO campus_tour_app;
GRANT UPDATE (BallotClosedAt, ChosenRevisionStopId, ChosenReason, ChosenVoteCount) ON OBJECT::dbo.TourStopVisits TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.TourStopVotes TO campus_tour_app;
GRANT UPDATE (RouteRevisionStopId, UpdatedAt) ON OBJECT::dbo.TourStopVotes TO campus_tour_app;
GRANT SELECT, INSERT ON OBJECT::dbo.TourStopLocks TO campus_tour_app;
GRANT UPDATE (UnlockedByUserId, UnlockedAt, UnlockReason) ON OBJECT::dbo.TourStopLocks TO campus_tour_app;
GRANT SELECT ON OBJECT::dbo.TourAllowedBranches TO campus_tour_app;
GRANT SELECT ON OBJECT::dbo.BranchRequests TO campus_tour_app;
GO
