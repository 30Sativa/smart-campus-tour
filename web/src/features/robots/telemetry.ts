/** Pose and planned path as a robot reports them in Fleet Sync; the Staff hub and the Technical diagnostics both carry them. */
export type FleetPose = { x: number; y: number; yaw: number; capturedAt: string }
export type FleetPlannedPath = { capturedAt: string; points: { x: number; y: number }[] }
