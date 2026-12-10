using System;

namespace SmartCampus.Domain.Entities;

public partial class RobotMapLoad
{
    public Guid RobotId { get; set; }

    public Guid? LoadedMapVersionId { get; set; }

    public byte[]? LoadedPackageSha256 { get; set; }

    public DateTimeOffset? MapLoadedAt { get; set; }

    public string? LastMapLoadErrorCode { get; set; }

    public DateTimeOffset? LastMapLoadErrorAt { get; set; }

    public DateTimeOffset UpdatedAt { get; set; }

    public virtual MapVersion? LoadedMapVersion { get; set; }

    public virtual Robot Robot { get; set; } = null!;
}
