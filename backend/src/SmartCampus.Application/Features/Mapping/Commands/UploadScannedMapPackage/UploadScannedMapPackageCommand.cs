using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Commands.UploadScannedMapPackage;

/// <summary>The scanned package from the robot (robot credential); <paramref name="RobotCode"/> comes from robot authentication.</summary>
public sealed record UploadScannedMapPackageCommand(string RobotCode, Guid MappingSessionId, byte[] PackageBytes)
    : ITourMutationCommand<UploadScannedMapPackageResult>;
