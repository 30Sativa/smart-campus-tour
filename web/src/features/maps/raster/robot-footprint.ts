/**
 * The robot's footprint in Nav2 (`robot/ros2_ws/src/robot_control/config/nav2_params.yaml`), in metres, so a map
 * can draw a stop or the robot at the size the robot really takes on the floor.
 */
export const ROBOT_LENGTH = 0.8
export const ROBOT_WIDTH = 0.56

/** The shortest the robot is drawn, as long as a stop's dot is wide: still findable, yet narrower than a corridor on a zoomed-out map. */
const ROBOT_MIN_LENGTH = 10

/** The robot at its real footprint on this raster, never shorter than a mark that can still be found. */
export const robotMarkLength = (resolution: number, unit: number, minimum = ROBOT_MIN_LENGTH) =>
  Math.max(ROBOT_LENGTH / resolution, minimum * unit)
