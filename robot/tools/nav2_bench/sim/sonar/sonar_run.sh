#!/bin/bash
# sonar_run.sh <config> <scenario> [seed]  -- one offline sonar run (real Nav2 V3) in domain 88
#   config  : off | legacy | shadow | enforce   (README.md)
#   scenario: clean | low_front | low_front_removed | door_bases | low_side | person_front | people_cross | crowd_oncoming | person_close |
#             person_follow | low_by_post | low_cross | low_late | low_late_removed | cam_blind_box | cam_stall_box | low_turn | low_turn_removed | low_turn_gone_early |
#             goal_blocked | goal_blocked_long | poi_side | start_back | spin_out | spin_in | turn_out | cam_blind_late | cam_stall_late | cam_blind_clear | noise | silent | cancel
# Output: $NAV2_BENCH_OUT/sonar/<config>_<scenario>_s<seed>/ (bot.npy sonar.npy goal.json nav.log ...)
# Needs: this worktree built (colcon build --packages-select stm32_bridge robot_navigation robot_control)
# over a runtime overlay that has robot_nav_plugins (SONAR_UNDERLAY, default the 7a3ef41ef7 V3 runtime).
S=$(cd "$(dirname "$0")" && pwd); WS=$(cd "$S/../../../../ros2_ws" && pwd)
B=${NAV2_BENCH_OUT:-$HOME/amr_logs/nav2_bench}/sonar; mkdir -p "$B"
cfg=$1 scen=$2 seed=${3:-1}
unset ROS_DISCOVERY_SERVER ROS_SUPER_CLIENT FASTRTPS_DEFAULT_PROFILES_FILE FASTDDS_DEFAULT_PROFILES_FILE ROS_STATIC_PEERS
export RMW_IMPLEMENTATION=rmw_fastrtps_cpp ROS_DOMAIN_ID=88 ROS_LOCALHOST_ONLY=1
set +u; source /opt/ros/humble/setup.bash; source "${SONAR_UNDERLAY:-$HOME/.cache/sct-runtime/7a3ef41ef7/install}/setup.bash"
source "$WS/install/setup.bash"
# never beside a live robot stack or a build (the J5005 has 4 cores; results would be unfair)
for p in $(pgrep -f lib/nav2_controller/controller_server); do
  tr '\0' '\n' < /proc/$p/environ 2>/dev/null | grep -qx ROS_DOMAIN_ID=88 || \
    { echo "ABORT: controller_server $p outside domain 88 is running (robot stack?)"; exit 3; }
done
# SONAR_ALLOW_QUEST=1: the Quest relay's ffmpeg/scrcpy may run (QUEST_ENCODER=copy: ~1 % of a core, 25/11/2026)
LOAD="colcon|cc1plus|ffmpeg|scrcpy"; [ "${SONAR_ALLOW_QUEST:-0}" = 1 ] && LOAD="colcon|cc1plus"
pgrep -x "$LOAD" >/dev/null && { echo "ABORT: external load running"; exit 3; }
R=$B/${cfg}_${scen}${LOW_SIDE_GAP:+_gap$LOW_SIDE_GAP}${LATE_AT:+_at$LATE_AT}${DOOR_BASE:+_base$DOOR_BASE}${TAG:+_$TAG}_s${seed}; rm -rf "$R"; mkdir -p "$R/roslog"; export ROS_LOG_DIR=$R/roslog
d88() { for p in $(ps -u $(id -u) -o pid=); do [ -r /proc/$p/environ ] || continue; tr "\0" "\n" < /proc/$p/environ 2>/dev/null | grep -qx "ROS_DOMAIN_ID=88" && [ "$p" != "$$" ] && [ "$p" != "$BASHPID" ] && echo $p; done; }
left=$(d88); [ -n "$left" ] && { echo "ABORT: domain-88 processes still running: $left"; exit 3; }

python3 "$S/sonar_world.py" "$R" > /dev/null
# NAVSIM_NAV2=<file>: the Nav2 params (default Baseline V3)
V3=${NAVSIM_NAV2:-$WS/src/robot_control/config/nav2_params_v3.yaml}
export NAVSIM_MAP=$R/sonar_world.yaml NAVSIM_SEED=$seed NAVSIM_NOISE=${NAVSIM_NOISE:-0.01,0.3} NAVSIM_AR=0.95
export NAVSIM_START=${NAVSIM_START:-0.0,0.0,0} NAVSIM_OUT=$R/bot.npy NAVSIM_SCAN_TOPIC=/robot_01/scan_map NAVSIM_SONAR_OUT=$R/sonar.npy
GOAL="6.8,6.0,1.5708"    # a scenario may override it with NAVSIM_GOAL x,y,yaw
# bridge sonar_publish_mode as navigation.launch.py sets it; NAVSIM_SONAR_PUBLISH=every_frame
# runs the guard on the 40 Hz stream (the commit 646b97fe behaviour) for an A/B.
case $cfg in
  off)     export NAVSIM_PARAMS=$V3 NAVSIM_SONAR_MODE=off NAVSIM_SONAR_MAX=2.0 NAVSIM_SONAR_PUBLISH=${NAVSIM_SONAR_PUBLISH:-every_frame};;
  legacy)  python3 "$S/legacy_params.py" "$V3" "$R/legacy.yaml" > /dev/null
           export NAVSIM_PARAMS=$R/legacy.yaml NAVSIM_SONAR_MODE=off NAVSIM_SONAR_MAX=2.0 NAVSIM_SONAR_PUBLISH=${NAVSIM_SONAR_PUBLISH:-every_frame};;
  shadow)  export NAVSIM_PARAMS=$V3 NAVSIM_SONAR_MODE=shadow NAVSIM_SONAR_MAX=6.0 NAVSIM_SONAR_PUBLISH=${NAVSIM_SONAR_PUBLISH:-on_change};;
  enforce) export NAVSIM_PARAMS=$V3 NAVSIM_SONAR_MODE=enforce NAVSIM_SONAR_MAX=6.0 NAVSIM_SONAR_PUBLISH=${NAVSIM_SONAR_PUBLISH:-on_change};;
  *) echo "unknown config $cfg"; exit 2;;
esac
LOW_TURN=${LOW_TURN:-6.25,0.65,0.10}       # inner corner of the L, swept by the left side in the turn (README.md)
case $scen in
  clean) ;;
  low_front)           export NAVSIM_SONAR_OBST="low,3.0,0.0,0.10";;
  low_front_removed)   # the same box, taken away REMOVE_AT (20) s into the goal, after the robot has stopped for it
                       export NAVSIM_SONAR_OBST="low,3.0,0.0,0.10,,${REMOVE_AT:-20}";;
  person_front)        # a person stands in the first leg 2.6 m out facing the robot (6-12 s), steps to 2.3 m
                       # (12-18 s), then walks on ahead out of the corridor (18-24 s): the robot must move on
                       export NAVSIM_SONAR_OBST="person,2.6,0,0,6,12,0,0,180;person,2.6,0,0,12,18,-0.05,0,180;person,2.3,0,0,18,24,0.9,0";;
  people_cross)        # three people walk across the first leg one after another (0.45 m/s), 2.5-4.6 m out
                       export NAVSIM_SONAR_OBST="person,2.5,-1.0,0,4,9,0,0.45;person,3.6,1.0,0,9,14,0,-0.45;person,4.6,-1.0,0,14,19,0,0.45";;
  crowd_oncoming)      # two people walk towards the robot along the walls (0.9 m/s), one crosses in between
                       export NAVSIM_SONAR_OBST="person,6.0,0.6,0,3,13,-0.9,0;person,6.5,-0.6,0,6,16,-0.9,0;person,3.5,-1.0,0,10,15,0,0.45";;
  person_close)        # a person cuts across right in front of the moving robot (triggered 1.0 m from the start point)
                       export NAVSIM_SONAR_OBST="person,3.0,-1.0,0,0,4,0,0.9,@1.0";;
  person_follow)       # a person walks ahead of the robot, slower than it (0.15 m/s), then leaves round the corner
                       export NAVSIM_SONAR_OBST="person,2.0,0,0,2,34,0.15,0";;
  low_by_post)         # a post the LiDAR sees beside the path, with a low base sticking 0.20 m out of it
                       # towards the path: only depth and the sonars see the base (the 'same surface' question)
                       export NAVSIM_SONAR_OBST="tall,3.0,0.62,0.10;low,3.0,0.40,0.12";;
  door_bases)          # a 0.9 m gap between two posts the LiDAR sees, 3 m out; DOOR_BASE (m, default 0.15) of a low
                       # base sticks out of each post into the gap, under the LiDAR plane (0 = no bases)
                       export NAVSIM_SONAR_OBST=$(python3 -c "
p = float('${DOOR_BASE:-0.15}'); s = ['tall,3.0,0.55,0.10', 'tall,3.0,-0.55,0.10']
if p > 0: s += [f'low,3.0,{0.45 - p + 0.10:.3f},0.10', f'low,3.0,{-(0.45 - p + 0.10):.3f},0.10']
print(';'.join(s))");;
  low_cross)           # a low thing (15 cm, LiDAR blind) rolls across the first leg 2.8 m out at 0.3 m/s
                       export NAVSIM_SONAR_OBST="low,2.8,-1.0,0.15,5,13,0,0.3";;
  low_late)            # a low box appears in the path when the robot's front is LATE_AT (0.75) m from it, and stays
                       export NAVSIM_SONAR_OBST="low,3.0,0.0,0.10,@${LATE_AT:-0.75}"; export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-420};;
  low_late_removed)    # the same, taken away 15 s after it appeared
                       export NAVSIM_SONAR_OBST="low,3.0,0.0,0.10,,15,@${LATE_AT:-0.75}";;
  cam_blind_box)       # a low box ahead; the camera returns nothing 6-12 s into the goal (covered, blinded)
                       export NAVSIM_SONAR_OBST="low,3.0,0.0,0.10" DEPTHSIM_DROPOUT=${DEPTHSIM_DROPOUT:-6,12,nan}
                       export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-420};;
  cam_blind_late|cam_stall_late)  # the camera returns nothing (NaN) / stops 6-14 s into the goal, and a low box appears
                       # 3.5 m out at 8 s, in the dark: nothing sees it until the camera is back (degraded mode, 30/11)
                       export NAVSIM_SONAR_OBST="low,3.5,0.0,0.10,8" DEPTHSIM_DROPOUT=${DEPTHSIM_DROPOUT:-6,14,$([ $scen = cam_blind_late ] && echo nan || echo stop)}
                       export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-420};;
  cam_blind_clear)     # the same 8 s without the camera and nothing in the way: what the degraded mode costs
                       export DEPTHSIM_DROPOUT=${DEPTHSIM_DROPOUT:-6,14,nan};;
  cam_stall_box)       # the same, the camera driver stops publishing instead
                       export NAVSIM_SONAR_OBST="low,3.0,0.0,0.10" DEPTHSIM_DROPOUT=${DEPTHSIM_DROPOUT:-6,12,stop}
                       export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-420};;
  low_side)            # beside the straight leg, LOW_SIDE_GAP (default 0.20) m from the robot's side
                       export NAVSIM_SONAR_OBST="low,3.0,$(python3 -c "print(f'{0.2814 + ${LOW_SIDE_GAP:-0.20} + 0.10:.3f}')"),0.10";;
  low_turn)            export NAVSIM_SONAR_OBST="low,$LOW_TURN"; export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-420};;
  low_turn_removed)    export NAVSIM_SONAR_OBST="low,$LOW_TURN,,${REMOVE_AT:-45}";;
  low_turn_gone_early) export NAVSIM_SONAR_OBST="low,$LOW_TURN,,${REMOVE_AT:-24}";;
  goal_blocked)        # a person stands on the goal (the POI) once the robot is 2.5 m from it, for 20 s, then walks off
                       export NAVSIM_SONAR_OBST="person,6.8,6.0,0,0,20,0,0,270,@2.5;person,6.8,6.0,0,20,26,0,0.5,90,@2.5"
                       export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-420};;
  goal_blocked_long)   # the same person stays (the POI stays taken)
                       export NAVSIM_SONAR_OBST="person,6.8,6.0,0,0,400,0,0,270,@2.5"; export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-420};;
  poi_side)            # the POI faces west (the goal ends with a 90 deg turn) and a person stands 0.53 m east of it
                       # (robot 2/12/2026: RPP refused the turn at the POI near people / a glass frame)
                       export NAVSIM_GOAL=6.8,6.0,3.1416
                       export NAVSIM_SONAR_OBST="person,7.33,6.0,0,0,300,0,0,180,@2.5"; export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-180};;
  start_back)          # the robot starts facing away from the route (west) while people cross the first leg: the goal
                       # begins with a half turn on the spot while the costmap changes (robot 30/11/2026: 301 deg)
                       export NAVSIM_START=0.0,0.0,180
                       export NAVSIM_SONAR_OBST="person,1.6,-1.0,0,1,6,0,0.45;person,2.4,1.0,0,4,9,0,-0.45;person,3.4,-1.0,0,8,13,0,0.45";;
  spin_out)            # the robot starts facing north, so the goal begins with a right turn on the spot (RPP
                       # rotate to heading); a low thing 0.21 m out of the front-right sonar, 0.68 m from the
                       # centre, outside the 0.56 m circle the padded body sweeps (robot 25/11/2026, 1105 and 1051)
                       export NAVSIM_START=0.0,0.0,90 NAVSIM_SONAR_OBST="low,0.452,0.572,0.05";;
  spin_in)             # the same turn; a low thing 0.12 m right of the right side, inside that circle: the front
                       # right corner sweeps it. No sonar beam, LiDAR plane or camera view covers it (a known limit)
                       export NAVSIM_START=0.0,0.0,90 NAVSIM_SONAR_OBST="low,0.45,0.26,0.05";;
  turn_out)            # a low thing on the OUTSIDE of the left turn at the corner: the front-right sonar sees it
                       # 0.23-0.32 m out during the turn, the body passes 0.20 m from it
                       export NAVSIM_SONAR_OBST="low,6.58,-0.27,0.05";;
  noise)               export NAVSIM_SONAR_SPURIOUS=${NAVSIM_SONAR_SPURIOUS:-0.03};;
  silent)              export NAVSIM_SONAR_SILENT_AT=${NAVSIM_SONAR_SILENT_AT:-8}; export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-150};;
  cancel)              export NAVSIM_CANCEL_AT=${NAVSIM_CANCEL_AT:-15};;
  *) echo "unknown scenario $scen"; exit 2;;
esac
# SONAR_REAL=1: the sonars as measured on the robot with PCB V2 (bags 30/11-2/12/2026: floor echo per sonar,
# p10:median:p90; the blind zone reports the floor; s4 works again, NAVSIM_SONAR_DEAD=4 for the old board).
# s2 read ~0.39 m on and off on 26/11 and 2/12 (something in its cone): not modelled, fix it on the robot first.
# CAMERA=1: camera mode as navigation.launch.py builds it now
# (camera_params(): depth in both costmaps, BT clears keep 2.2 m) and depthsim.py drawing the first
# "low" obstacle as a box only depth and sonar see (not the LiDAR).
if [ "${SONAR_REAL:-0}" = 1 ]; then
  export NAVSIM_SONAR_FLOOR=${NAVSIM_SONAR_FLOOR:-0.55:0.64:0.77,0.61:0.70:0.85,0.72:0.82:0.98,0.47:0.55:0.70} NAVSIM_SONAR_DEAD=${NAVSIM_SONAR_DEAD-}
fi
if [ "${CAMERA:-0}" = 1 ]; then
  # CAMERA_LAUNCH=<file>: take camera_params() from that navigation.launch.py (e.g. an older commit's,
  # git show <sha>:robot/ros2_ws/src/robot_navigation/launch/navigation.launch.py > file)
  python3 - "$NAVSIM_PARAMS" "${CAMERA_LAUNCH:-$WS/src/robot_navigation/launch/navigation.launch.py}" "$R" <<'PYEOF' || exit 2
import importlib.util, sys, yaml
src_params, launch, out = sys.argv[1:]
spec = importlib.util.spec_from_file_location('nav', launch)
nav = importlib.util.module_from_spec(spec); spec.loader.exec_module(nav)
params, notes = nav.camera_params(yaml.safe_load(open(src_params)), out); assert not notes, notes
yaml.safe_dump(params, open(f'{out}/camera_params.yaml', 'w'), sort_keys=False, width=100000)
PYEOF
  export NAVSIM_PARAMS=$R/camera_params.yaml
  # depthsim draws the same things as sonarsim (sim/world.py): people, posts, low things. CAMERA_BLIND=1: the
  # camera does not see the low things (beside the robot, outside its view, or put there after it passed):
  # only the sonars can. DEPTHSIM_FLOOR: share of the glossy floor that returns (default 0.1, measured).
  export DEPTHSIM_OUT=$R/depthsim.json DEPTHSIM_FLOOR=${DEPTHSIM_FLOOR:-0.1}
  if [ "${CAMERA_BLIND:-0}" = 1 ]; then
    export DEPTHSIM_OBST=$(echo "${NAVSIM_SONAR_OBST:-}" | tr ';' '\n' | awk -F, '$1 != "low"' | paste -sd ';' -)
  else
    export DEPTHSIM_OBST=${NAVSIM_SONAR_OBST:-}
  fi
fi
env | grep -E "^NAVSIM_|^LOW_TURN|^REMOVE_AT|^DEPTHSIM_|^CAMERA|^SONAR_REAL|^SIM_MODE|^MODE_MANAGER|^MV_" | sort > "$R/env.txt"
# SIM_MODE_MANAGER=1: the robot's mode_manager (its config/mode_manager.yaml) between the smoother and the robot model, as
# on the robot (it resends the newest cmd_vel_nav on its own timer; MODE_MANAGER_RATE=<Hz> overrides the file's rate);
# the model then reads cmd_vel. With NAVSIM_BRIDGE_HZ the model also resends on the bridge's timer (fakebot2.py).
MM=; if [ "${SIM_MODE_MANAGER:-0}" = 1 ]; then
  export NAVSIM_CMD_TOPIC=/robot_01/cmd_vel
  MMR=; [ -n "${MODE_MANAGER_RATE:-}" ] && MMR="-p output_rate_hz:=$(LC_ALL=C printf %.1f $MODE_MANAGER_RATE)"
  setsid ros2 run robot_control mode_manager_node --ros-args -r __ns:=/robot_01 --params-file $WS/src/robot_control/config/mode_manager.yaml \
    -p initial_mode:=explore $MMR -p require_motion_permit:=false -p require_stm32_link:=false >> "$R/nav.log" 2>&1 & MM=$!
fi
setsid python3 "$S/../fakebot2.py" >> "$R/nav.log" 2>&1 & F=$!
setsid python3 "$S/sonarsim.py" >> "$R/nav.log" 2>&1 & SS=$!
D=; [ "${CAMERA:-0}" = 1 ] && { setsid python3 "$S/../../../depth_camera/depthsim.py" >> "$R/nav.log" 2>&1 & D=$!; }
# camera mode's depth layers mark and clear from depth_lidar_filter's outputs when the params say so
# (a CAMERA_LAUNCH from a runtime overlay brings that runtime's own depth_lidar_filter, if it has one)
DFPATH=; [ -n "${CAMERA_LAUNCH:-}" ] && { p=$(dirname "$CAMERA_LAUNCH")/../../../lib/python3.10/site-packages
  [ -f "$p/robot_navigation/depth_lidar_filter.py" ] && DFPATH=$(cd "$p" && pwd); }
DF=; [ "${CAMERA:-0}" = 1 ] && grep -q points_unexplained "$NAVSIM_PARAMS" && {
  echo "depth_lidar_filter from ${DFPATH:-this worktree}" >> "$R/nav.log"
  PYTHONPATH=${DFPATH:+$DFPATH:}${PYTHONPATH:-} setsid python3 -m robot_navigation.depth_lidar_filter --ros-args -r __ns:=/robot_01 -p fov_left_deg:=29.0 -p fov_right_deg:=27.0 ${DEPTH_FILTER_ARGS:-} >> "$R/nav.log" 2>&1 & DF=$!; }
sleep 2
setsid ros2 launch "$S/../sim.launch.py" >> "$R/nav.log" 2>&1 & L=$!
python3 "$S/cpu_log.py" "$R/cpu.csv" & C=$!
python3 "$S/sonar_goals.py" "$R/goal.json" "${NAVSIM_GOAL:-$GOAL}" >> "$R/nav.log" 2>&1
sleep 1
kill -INT $C 2>/dev/null
for g in $L $SS $F $D $DF $MM; do kill -INT -- -$g 2>/dev/null; done; sleep 6
for g in $L $SS $F $D $DF $MM; do kill -9 -- -$g 2>/dev/null; done; wait 2>/dev/null
left=$(d88); [ -n "$left" ] && kill -9 $left
python3 "$S/sonar_report.py" "$R" | tee "$R/summary.txt"
