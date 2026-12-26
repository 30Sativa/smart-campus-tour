using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Commands.ReceiveMappingPreview;

/// <summary>A preview frame from the robot (robot credential); <paramref name="RobotCode"/> comes from robot authentication.</summary>
/// <paramref name="Grid"/> and <paramref name="Pose"/> are optional: a bridge older than them sends only the PNG.
public sealed record ReceiveMappingPreviewCommand(string RobotCode, Guid MappingSessionId, DateTimeOffset CapturedAt, byte[] Png,
    MappingPreviewGrid? Grid = null, MappingRobotPose? Pose = null)
    : ICommand<MappingPreviewAck>;
