-- Read-only export of the POIs the open routes use, as one JSON array, for
-- scripts/draft_poi_content.py. Schema: backend/database/smart-campus-tour-schema-v1.27.sql.
--
-- poiId is the id the backend sends to the assistant in the POI snapshot
-- (EfStudentTourViewReader.FindCurrentPoiAsync): PoiProposalRevisionId for a
-- VERSIONED route (latest revision), Pois.Id for a LEGACY route. Editing a POI
-- and publishing a new route revision changes the id; export again then.
-- Only names, descriptions and approved narration are read: no users, rosters
-- or Tour data.
SET NOCOUNT ON;

WITH latest AS (
    SELECT rr.Id, rr.RouteId,
           ROW_NUMBER() OVER (PARTITION BY rr.RouteId ORDER BY rr.RevisionNumber DESC) AS rn
    FROM dbo.RouteRevisions rr
    JOIN dbo.Routes r ON r.Id = rr.RouteId
    WHERE r.IsActive = 1 AND r.AuthoringMode = 'VERSIONED'
),
versioned AS (
    SELECT s.PoiProposalRevisionId AS poiId, s.Name AS name, pr.Purpose AS purpose,
           pr.Description AS description, s.NarrationText AS narrationText, r.Name AS routeName
    FROM latest l
    JOIN dbo.Routes r ON r.Id = l.RouteId
    JOIN dbo.RouteRevisionStops s ON s.RouteRevisionId = l.Id
    JOIN dbo.PoiProposalRevisions pr ON pr.Id = s.PoiProposalRevisionId
    WHERE l.rn = 1
),
legacy AS (
    SELECT p.Id AS poiId, p.Name AS name, CAST(NULL AS NVARCHAR(500)) AS purpose,
           p.Description AS description, CAST(p.NarrationText AS NVARCHAR(4000)) AS narrationText,
           r.Name AS routeName
    FROM dbo.Routes r
    JOIN dbo.RouteStops rs ON rs.RouteId = r.Id
    JOIN dbo.Pois p ON p.Id = rs.PoiId
    WHERE r.IsActive = 1 AND r.AuthoringMode = 'LEGACY' AND p.IsActive = 1
),
allPois AS (
    SELECT * FROM versioned UNION ALL SELECT * FROM legacy
)
SELECT ISNULL((
    SELECT LOWER(CONVERT(CHAR(36), poiId)) AS poiId, MIN(name) AS name, MIN(purpose) AS purpose,
           MIN(description) AS description, MIN(narrationText) AS narrationText,
           STRING_AGG(routeName, N'; ') AS routes
    FROM allPois
    GROUP BY poiId
    ORDER BY MIN(name)
    FOR JSON PATH, INCLUDE_NULL_VALUES
), N'[]') AS pois;
