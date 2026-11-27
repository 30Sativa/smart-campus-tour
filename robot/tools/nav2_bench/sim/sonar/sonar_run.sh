#!/bin/bash
# sonar_run.sh <config> <scenario> [seed]  -- one offline sonar run (real Nav2 V3) in domain 88
#   config  : off | legacy | shadow | enforce   (README.md)
#   scenario: clean | low_front | low_side | person_front | people_cross | low_cross | low_turn | low_turn_removed | low_turn_gone_early | noise | silent | cancel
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
R=$B/${cfg}_${scen}${LOW_SIDE_GAP:+_gap$LOW_SIDE_GAP}${TAG:+_$TAG}_s${seed}; rm -rf "$R"; mkdir -p "$R/roslog"; export ROS_LOG_DIR=$R/roslog
d88() { for p in $(ps -u $(id -u) -o pid=); do [ -r /proc/$p/environ ] || continue; tr "\0" "\n" < /proc/$p/environ 2>/dev/null | grep -qx "ROS_DOMAIN_ID=88" && [ "$p" != "$$" ] && [ "$p" != "$BASHPID" ] && echo $p; done; }
left=$(d88); [ -n "$left" ] && { echo "ABORT: domain-88 processes still running: $left"; exit 3; }

python3 "$S/sonar_world.py" "$R" > /dev/null
V3=$WS/src/robot_control/config/nav2_params_v3.yaml
export NAVSIM_MAP=$R/sonar_world.yaml NAVSIM_SEED=$seed NAVSIM_NOISE=${NAVSIM_NOISE:-0.01,0.3} NAVSIM_AR=0.95
export NAVSIM_START="0.0,0.0,0" NAVSIM_OUT=$R/bot.npy NAVSIM_SCAN_TOPIC=/robot_01/scan_map NAVSIM_SONAR_OUT=$R/sonar.npy
GOAL="6.8,6.0,1.5708"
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
  person_front)        # a person blocks the first leg 2.6 m out, steps to the bumper, then walks away
                       # sideways at 18 s (0.70 m wide: no way round in the 1.6 m corridor)
                       export NAVSIM_SONAR_OBST="tall,2.6,0.0,0.35,6,12,0,0;tall,2.6,0.0,0.35,12,18,-0.06,0;tall,2.24,0.0,0.35,18,60,0,0.5";;
  low_cross)           # a low thing (15 cm, LiDAR blind) rolls across the first leg 2.8 m out at 0.3 m/s
                       export NAVSIM_SONAR_OBST="low,2.8,-1.0,0.15,5,13,0,0.3";;
  people_cross)        # three people walk across the first leg one after another (0.5 m/s), 2.5-4.5 m out
                       export NAVSIM_SONAR_OBST="tall,2.5,-1.0,0.25,4,9,0,0.45;tall,3.6,1.0,0.25,9,14,0,-0.45;tall,4.6,-1.0,0.25,14,19,0,0.45";;
  low_side)            # beside the straight leg, LOW_SIDE_GAP (default 0.20) m from the robot's side
                       export NAVSIM_SONAR_OBST="low,3.0,$(python3 -c "print(f'{0.2814 + ${LOW_SIDE_GAP:-0.20} + 0.10:.3f}')"),0.10";;
  low_turn)            export NAVSIM_SONAR_OBST="low,$LOW_TURN"; export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-420};;
  low_turn_removed)    export NAVSIM_SONAR_OBST="low,$LOW_TURN,,${REMOVE_AT:-45}";;
  low_turn_gone_early) export NAVSIM_SONAR_OBST="low,$LOW_TURN,,${REMOVE_AT:-24}";;
  noise)               export NAVSIM_SONAR_SPURIOUS=${NAVSIM_SONAR_SPURIOUS:-0.03};;
  silent)              export NAVSIM_SONAR_SILENT_AT=${NAVSIM_SONAR_SILENT_AT:-8}; export NAVSIM_GOAL_TIMEOUT=${NAVSIM_GOAL_TIMEOUT:-150};;
  cancel)              export NAVSIM_CANCEL_AT=${NAVSIM_CANCEL_AT:-15};;
  *) echo "unknown scenario $scen"; exit 2;;
esac
# SONAR_REAL=1: the sonars as measured on the robot 23-25/11/2026 (floor echo per sonar, blind zone
# reports the floor, s4 broken). CAMERA=1: camera mode as navigation.launch.py builds it now
# (camera_params(): depth in both costmaps, BT clears keep 2.2 m) and depthsim.py drawing the first
# "low" obstacle as a box only depth and sonar see (not the LiDAR).
if [ "${SONAR_REAL:-0}" = 1 ]; then
  export NAVSIM_SONAR_FLOOR=${NAVSIM_SONAR_FLOOR:-0.46:0.60:0.77,0.58:0.71:0.93,0.64:0.78:0.83,none} NAVSIM_SONAR_DEAD=${NAVSIM_SONAR_DEAD:-4}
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
  # CAMERA_BLIND=1: the camera does not see the low obstacle (beside the robot, outside its 58
  # degree view, or put there after the camera passed): only the sonars can
  # the first static "low" (no times) is depthsim's box; timed ones move like the people below
  low=$(echo "${NAVSIM_SONAR_OBST:-}" | tr ';' '\n' | grep '^low,' | awk -F, 'NF <= 4' | head -1)
  if [ -n "$low" ] && [ "${CAMERA_BLIND:-0}" != 1 ]; then
    IFS=, read -r _ bx by br _rest <<< "$low"
    export DEPTHSIM_BOX=$(python3 -c "print(f'{$bx-$br:.3f},{$by-$br:.3f},{$bx+$br:.3f},{$by+$br:.3f},0.15')")
  fi
  export DEPTHSIM_OUT=$R/depthsim.json DEPTHSIM_FLOOR=${DEPTHSIM_FLOOR:-1}
  # people (kind tall) are seen by the camera as well as the LiDAR; timed low things by the camera only
  export DEPTHSIM_OBST=$(echo "${NAVSIM_SONAR_OBST:-}" | tr ';' '\n' | awk -F, '$1 == "tall" || ($1 == "low" && NF > 4)' | paste -sd ';' -)
fi
env | grep -E "^NAVSIM_|^LOW_TURN|^REMOVE_AT|^DEPTHSIM_|^CAMERA|^SONAR_REAL" | sort > "$R/env.txt"
setsid python3 "$S/../fakebot2.py" >> "$R/nav.log" 2>&1 & F=$!
setsid python3 "$S/sonarsim.py" >> "$R/nav.log" 2>&1 & SS=$!
D=; [ "${CAMERA:-0}" = 1 ] && { setsid python3 "$S/../../../depth_camera/depthsim.py" >> "$R/nav.log" 2>&1 & D=$!; }
# camera mode's depth layers mark and clear from depth_lidar_filter's outputs when the params say so
DF=; [ "${CAMERA:-0}" = 1 ] && grep -q points_unexplained "$NAVSIM_PARAMS" && {
  setsid python3 -m robot_navigation.depth_lidar_filter --ros-args -r __ns:=/robot_01 -p fov_left_deg:=29.0 -p fov_right_deg:=29.0 >> "$R/nav.log" 2>&1 & DF=$!; }
sleep 2
setsid ros2 launch "$S/../sim.launch.py" >> "$R/nav.log" 2>&1 & L=$!
python3 "$S/cpu_log.py" "$R/cpu.csv" & C=$!
python3 "$S/sonar_goals.py" "$R/goal.json" "$GOAL" >> "$R/nav.log" 2>&1
sleep 1
kill -INT $C 2>/dev/null
for g in $L $SS $F $D $DF; do kill -INT -- -$g 2>/dev/null; done; sleep 6
for g in $L $SS $F $D $DF; do kill -9 -- -$g 2>/dev/null; done; wait 2>/dev/null
left=$(d88); [ -n "$left" ] && kill -9 $left
python3 "$S/sonar_report.py" "$R" | tee "$R/summary.txt"
