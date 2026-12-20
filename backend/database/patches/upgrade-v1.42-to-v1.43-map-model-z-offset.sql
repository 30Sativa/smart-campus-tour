-- ADR-0100 (bổ sung 20/12/2026): dbo.MapVersionModels.Z0, how far Technical raised or lowered the scan on the uploaded
-- model, in metres along the model's up axis. It does not take part in the floor fit (Theta, Scale, X0, Y0) or in
-- CK_MapVersionModels_Fit, so an IDENTITY model can carry it too. Existing models start at 0, as they were drawn.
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
    IF ISNULL(@version, N'') NOT IN (N'1.42', N'1.43')
        THROW 51430, 'Expected a v1.42 schema before the v1.43 map model Z offset patch.', 1;

    IF @version = N'1.42' AND COL_LENGTH(N'dbo.MapVersionModels', N'Z0') IS NULL
        ALTER TABLE dbo.MapVersionModels ADD Z0 FLOAT NOT NULL CONSTRAINT DF_MapVersionModels_Z0 DEFAULT (0);

    IF COL_LENGTH(N'dbo.MapVersionModels', N'Z0') IS NULL
        THROW 51431, 'The MapVersionModels.Z0 column is required.', 1;

    IF @version = N'1.42'
        EXEC sys.sp_updateextendedproperty @name=N'CampusTourSchemaVersion', @value=N'1.43';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
