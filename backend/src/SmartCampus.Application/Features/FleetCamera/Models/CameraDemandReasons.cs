namespace SmartCampus.Application.Features.FleetCamera.Models;

public static class CameraDemandReasons
{
    /// <summary>A Tour assigned to this robot is RUNNING: students and the Operator watch it.</summary>
    public const string TourRunning = "TOUR_RUNNING";

    /// <summary>A Staff page (start check) holds a lease on this robot's camera.</summary>
    public const string StaffWatching = "STAFF_WATCHING";

    /// <summary>Nobody needs the camera: the robot stops capturing.</summary>
    public const string Idle = "IDLE";
}
