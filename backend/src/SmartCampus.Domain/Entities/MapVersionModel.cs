namespace SmartCampus.Domain.Entities;

/// <summary>
/// ADR-0100: a 3D model (.glb on Cloudinary) attached to one map version with its similarity fit. At most one row per
/// version has RemovedAt null; replacing or removing a model stamps RemovedAt and keeps the row for audit.
/// </summary>
public class MapVersionModel
{
    public Guid Id { get; set; }

    public Guid MapVersionId { get; set; }

    public string ModelUrl { get; set; } = null!;

    public byte[] ModelSha256 { get; set; } = null!;

    public int SizeBytes { get; set; }

    public string FitMethod { get; set; } = null!;

    public double Theta { get; set; }

    public double Scale { get; set; }

    public double X0 { get; set; }

    public double Y0 { get; set; }

    /// <summary>v1.43: raises (+) or lowers (-) the scan along the model's vertical axis (glTF y), in metres.</summary>
    public double Z0 { get; set; }

    public string? LandmarksJson { get; set; }

    public double? MedianResidualMeters { get; set; }

    public double? MaxResidualMeters { get; set; }

    public Guid UploadedByUserId { get; set; }

    public Guid UploadRequestId { get; set; }

    public DateTimeOffset UploadedAt { get; set; }

    public DateTimeOffset? RemovedAt { get; set; }

    public Guid? RemovedByUserId { get; set; }

    public virtual MapVersion MapVersion { get; set; } = null!;
}
