namespace SmartCampus.Application.Features.MapPoi.PoiImport;

public sealed record PoiCaptureFile(
    string Id, string Name, string MapYaml, string FrameId,
    decimal X, decimal Y, decimal Yaw, PoiCaptureQuaternion? Quaternion, bool Verified);
