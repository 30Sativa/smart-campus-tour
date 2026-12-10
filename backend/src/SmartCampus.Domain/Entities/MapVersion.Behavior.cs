using System.Security.Cryptography;

namespace SmartCampus.Domain.Entities;

public partial class MapVersion
{
    public bool IsRetired => RetiredAt is not null;

    public bool IsValid => ValidationStatus == "VALID";

    /// <summary>A robot's newest check across all maps must be a pass on this exact version and package.</summary>
    public bool IsCurrentlyDeployedOn(MapDeploymentCheck? latestDeployment) =>
        latestDeployment is not null &&
        latestDeployment.MapVersionId == Id &&
        latestDeployment.LocalizationPassed &&
        latestDeployment.DisplayPassed &&
        CryptographicOperations.FixedTimeEquals(latestDeployment.PackageSha256, PackageSha256);
}
