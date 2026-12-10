#!/usr/bin/env bash
# Forward the local Quest stream (MediaMTX on this NUC) to the public relay on EC2.
# No re-encoding (-c copy): almost no CPU. Run by the quest-relay-push service, which
# restarts this script if it dies.
# The push costs ~1.5 Mbit/s of uplink, which hurts on a phone hotspot, so by default it runs
# only while "robot nav --fleet" holds the workflow lock (a web Tour can run) and stops a few
# seconds after that session ends.
#   RELAY_SRT_URL      srt://... printed by relay/install-relay.sh on EC2 (relay-push.env)
#   RELAY_SOURCE       default rtsp://127.0.0.1:8554/quest
#   RELAY_PUSH_WHEN    fleet (default): only during "robot nav --fleet"; always: push all the time
#   RELAY_POLL_SECONDS how often the workflow lock is checked, default 2
set -u
cd "$(dirname "$0")/.."
# Read the values literally: the URL contains '&' and '?', so the file is not sourced.
env_value() { [ -f relay-push.env ] && sed -n "s/^$1=//p" relay-push.env | tail -n 1 | tr -d "\"'\r"; }
RELAY_SRT_URL=${RELAY_SRT_URL:-$(env_value RELAY_SRT_URL)}
: "${RELAY_SRT_URL:?set RELAY_SRT_URL in relay-push.env (printed by relay/install-relay.sh on EC2)}"
WHEN=${RELAY_PUSH_WHEN:-$(env_value RELAY_PUSH_WHEN)}
WHEN=${WHEN:-fleet}
POLL=${RELAY_POLL_SECONDS:-2}
SOURCE=${RELAY_SOURCE:-rtsp://127.0.0.1:8554/quest}
LOCK=${SCT_ROBOT_STATE:-$HOME/.local/state/sct-robot}/workflow.lock
case "$WHEN" in fleet|always) ;; *) echo "RELAY_PUSH_WHEN must be fleet or always, not '$WHEN'" >&2; exit 2 ;; esac
echo "RELAY_PUSH ${SOURCE} -> ${RELAY_SRT_URL%%\?*} (when: $WHEN)"

# True while "robot nav --fleet" runs. robot writes {"workflow": "nav", "fleet": true, ..., "pid": N}
# into the lock and keeps that pid for the whole session, so the file is only read (never locked
# here: a probe could make robot's own exclusive lock fail) and the pid tells a stale file apart.
fleet_session() {
  local info pid
  info=$(cat "$LOCK" 2>/dev/null) || return 1
  case "$info" in *'"workflow": "nav"'*) ;; *) return 1 ;; esac
  case "$info" in *'"fleet": true'*) ;; *) return 1 ;; esac
  pid=$(printf '%s' "$info" | sed -n 's/.*"pid": \([0-9][0-9]*\).*/\1/p')
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}
wanted() { [ "$WHEN" = always ] || fleet_session; }

child=
stop_child() {
  [ -n "$child" ] || return 0
  kill "$child" 2>/dev/null
  wait "$child" 2>/dev/null
  child=
}
trap 'stop_child; exit 0' TERM INT

idle_said=
while :; do
  if [ -n "$child" ] && ! kill -0 "$child" 2>/dev/null; then
    wait "$child"; echo "RELAY_PUSH ffmpeg exited with $? (no local stream yet or network down); retry in 3 s"
    child=
    sleep 3 & wait $!
  fi
  if wanted; then
    if [ -z "$child" ]; then
      echo "RELAY_PUSH start"
      ffmpeg -hide_banner -loglevel warning -nostats \
        -fflags nobuffer -flags low_delay -rtsp_transport tcp -i "$SOURCE" \
        -map 0:v:0 -c copy -f mpegts "$RELAY_SRT_URL" </dev/null &
      child=$!
      idle_said=
    fi
  else
    if [ -n "$child" ]; then
      echo "RELAY_PUSH stop: the robot nav --fleet session ended"
      stop_child
    fi
    [ -n "$idle_said" ] || { echo "RELAY_PUSH idle until robot nav --fleet runs"; idle_said=1; }
  fi
  sleep "$POLL" & wait $!
done
