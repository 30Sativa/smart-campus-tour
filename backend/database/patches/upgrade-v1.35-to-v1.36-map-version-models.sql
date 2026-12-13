-- Map version models (v1.36, ADR-0100): new dbo.MapVersionModels, one optional uploaded .glb per map version
-- with its similarity fit (FitMethod IDENTITY | LANDMARKS), trusted CHECK constraints and the filtered unique
-- index UX_MapVersionModels_ActiveVersion (one row with RemovedAt IS NULL per version). No existing row changes.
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
        THROW 51360, 'Expected a v1.35 schema before the v1.36 map version models patch.', 1;

    IF @version = N'1.35' AND OBJECT_ID(N'dbo.MapVersionModels', N'U') IS NULL
    BEGIN
        EXEC sys.sp_executesql N'CREATE TABLE dbo.MapVersionModels
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    MapVersionId             UNIQUEIDENTIFIER          NOT NULL,
    ModelUrl                 NVARCHAR(500)             NOT NULL,
    ModelSha256              BINARY(32)                NOT NULL,
    SizeBytes                INT                       NOT NULL,
    FitMethod                VARCHAR(20)               NOT NULL,
    Theta                    FLOAT                     NOT NULL,
    Scale                    FLOAT                     NOT NULL,
    X0                       FLOAT                     NOT NULL,
    Y0                       FLOAT                     NOT NULL,
    LandmarksJson            NVARCHAR(4000)            NULL,
    MedianResidualMeters     FLOAT                     NULL,
    MaxResidualMeters        FLOAT                     NULL,
    UploadedByUserId         UNIQUEIDENTIFIER          NOT NULL,
    UploadRequestId          UNIQUEIDENTIFIER          NOT NULL,
    UploadedAt               DATETIMEOFFSET(3)         NOT NULL,
    RemovedAt                DATETIMEOFFSET(3)         NULL,
    RemovedByUserId          UNIQUEIDENTIFIER          NULL,

    CONSTRAINT PK_MapVersionModels PRIMARY KEY (Id),
    CONSTRAINT FK_MapVersionModels_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_MapVersionModels_UploadedByUserId FOREIGN KEY (UploadedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_MapVersionModels_RemovedByUserId FOREIGN KEY (RemovedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT UQ_MapVersionModels_UploaderRequest UNIQUE (UploadedByUserId, UploadRequestId),
    CONSTRAINT CK_MapVersionModels_Url CHECK (ModelUrl LIKE N''https://%''),
    CONSTRAINT CK_MapVersionModels_Size CHECK (SizeBytes BETWEEN 1 AND 10485760),
    CONSTRAINT CK_MapVersionModels_Fit CHECK (Scale > 0 AND
        ((FitMethod = ''IDENTITY'' AND LandmarksJson IS NULL AND MedianResidualMeters IS NULL AND MaxResidualMeters IS NULL)
         OR (FitMethod = ''LANDMARKS'' AND LandmarksJson IS NOT NULL AND ISJSON(LandmarksJson) = 1
             AND MedianResidualMeters >= 0 AND MaxResidualMeters >= MedianResidualMeters))),
    CONSTRAINT CK_MapVersionModels_Removed CHECK
        ((RemovedAt IS NULL AND RemovedByUserId IS NULL) OR (RemovedAt IS NOT NULL AND RemovedByUserId IS NOT NULL))
);';
        EXEC sys.sp_executesql N'CREATE UNIQUE INDEX UX_MapVersionModels_ActiveVersion ON dbo.MapVersionModels(MapVersionId) WHERE RemovedAt IS NULL;';
    END;

    -- Post-checks (run on both upgraded and already-v1.36 databases).
    IF OBJECT_ID(N'dbo.MapVersionModels', N'U') IS NULL
        OR (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersionModels')
            AND name IN (N'CK_MapVersionModels_Url', N'CK_MapVersionModels_Size', N'CK_MapVersionModels_Fit', N'CK_MapVersionModels_Removed')
            AND is_disabled=0 AND is_not_trusted=0) <> 4
        OR (SELECT COUNT(*) FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersionModels')
            AND is_disabled=0 AND is_not_trusted=0) <> 3
        OR NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MapVersionModels')
            AND name=N'UX_MapVersionModels_ActiveVersion' AND is_unique=1 AND has_filter=1)
        OR NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.MapVersionModels')
            AND name=N'UQ_MapVersionModels_UploaderRequest' AND type=N'UQ')
        THROW 51361, 'The trusted v1.36 MapVersionModels table, constraints and indexes are required.', 1;

    IF @version = N'1.35'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.36';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
