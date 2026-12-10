-- ADR-0076 (FR-29) pre-rollout report: which saved route stops the new READY check
-- DWELL_SHORTER_THAN_NARRATION would refuse. Read-only: one SELECT, no writes, no viewer data.
--
-- Estimated narration seconds = CEILING(characters / @CharsPerSecond), where characters is the
-- stop's saved NarrationText without surrounding white space. Set @CharsPerSecond to the deployed
-- Routes:NarrationCharsPerSecond (10 by default). The backend also normalizes the text to Unicode
-- NFC before counting; T-SQL cannot, so text stored decomposed (NFD) is counted a little longer
-- here than by the backend, never shorter.
--
-- Run on the target database, e.g.:
--   sqlcmd -S <server> -d SmartCampusTourV11 -E -C -W -s "|" -i backend/database/reports/dwell-shorter-than-narration.sql
SET NOCOUNT ON;
DECLARE @CharsPerSecond DECIMAL(9,3) = 10;

WITH stopNarration AS
(
    SELECT s.RouteRevisionId, s.StopOrder, s.Name AS PoiName, s.DwellSeconds,
           LEN(TRIM(NCHAR(32) + NCHAR(9) + NCHAR(10) + NCHAR(13) FROM s.NarrationText)) AS NarrationCharacters
    FROM dbo.RouteRevisionStops s
    WHERE s.NarrationText IS NOT NULL
)
SELECT rr.Name AS RouteName, rr.RevisionNumber,
       CASE WHEN rr.RevisionNumber = (SELECT MAX(x.RevisionNumber) FROM dbo.RouteRevisions x WHERE x.RouteId = rr.RouteId)
            THEN 1 ELSE 0 END AS IsNewestRevision,
       (SELECT COUNT(*) FROM dbo.Tours t WHERE t.RouteRevisionId = rr.Id AND t.State IN ('SCHEDULED', 'READY')) AS OpenTours,
       n.StopOrder, n.PoiName, n.DwellSeconds, n.NarrationCharacters,
       CAST(CEILING(n.NarrationCharacters / @CharsPerSecond) AS INT) AS EstimatedNarrationSeconds
FROM stopNarration n
JOIN dbo.RouteRevisions rr ON rr.Id = n.RouteRevisionId
WHERE n.NarrationCharacters > 0
  AND n.DwellSeconds < CEILING(n.NarrationCharacters / @CharsPerSecond)
ORDER BY rr.Name, rr.RevisionNumber, n.StopOrder;
