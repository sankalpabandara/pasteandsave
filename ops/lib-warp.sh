#!/usr/bin/env bash
# Asks Cloudflare for WARP registrations at a pace it accepts. Sourced by
# warp-pool.sh and warp-rotate.sh.
#
# Both scripts used to delete an exit's registration and then ask for a new
# one, each at its own pace. On 2026-12-24 they made about 2,900 requests in
# fourteen hours, often at the same moment, and Cloudflare turned down 407 of
# them, asking for up to 90 seconds of quiet each time. By then the old
# registration was gone, so the exit was left with none and could not connect:
# close to nine hours of it that day, added up over the nine exits.
#
# So both scripts share one queue. There is a gap between requests, a pause
# for everyone when one is turned down, and an old registration is deleted
# only when it is that exit's turn to be given the next one.

WARP_REG_LOCK="${WARP_REG_LOCK:-/tmp/pasteandsave-warp-register.lock}"
# Holds one number: the epoch second from which the next request may be made.
WARP_REG_STATE="${WARP_REG_STATE:-/var/lib/pasteandsave/warp-register-next}"
# Requests were turned down once about six had been granted within a minute.
WARP_REG_GAP="${WARP_REG_GAP:-15}"
# The longest wait Cloudflare asked for.
WARP_REG_PAUSE="${WARP_REG_PAUSE:-90}"
WARP_REG_TRIES="${WARP_REG_TRIES:-3}"
# How long to stand in the queue behind the other script.
WARP_REG_QUEUE="${WARP_REG_QUEUE:-300}"

# Seconds until the next request may be made.
warp_reg_wait() {
  local next wait
  next="$(cat "$WARP_REG_STATE" 2>/dev/null)"
  case "$next" in "" | *[!0-9]*) next=0 ;; esac
  wait=$((next - $(date +%s)))
  [ "$wait" -lt 0 ] && wait=0
  # A clock that was set back must not stop registrations for good.
  [ "$wait" -gt "$WARP_REG_PAUSE" ] && wait="$WARP_REG_PAUSE"
  echo "$wait"
}

warp_reg_hold() {
  mkdir -p "$(dirname "$WARP_REG_STATE")"
  echo $(($(date +%s) + $1)) >"$WARP_REG_STATE"
}

# warp_register <replace|missing> <warp-cli command and its options...>
#
# "replace" gives up the registration the exit has, "missing" is for an exit
# that has none. True once the exit has a new registration. When it is false
# after "replace" the exit may have none, which warp_unregistered tells.
warp_register() {
  local kind="$1" rc=1
  shift
  exec 8>"$WARP_REG_LOCK"
  if ! flock -w "$WARP_REG_QUEUE" 8; then
    exec 8>&-
    return 1
  fi
  for _ in $(seq 1 "$WARP_REG_TRIES"); do
    sleep "$(warp_reg_wait)"
    if [ "$kind" = replace ]; then
      "$@" registration delete >/dev/null 2>&1
      kind=missing
    fi
    if "$@" registration new >/dev/null 2>&1; then
      warp_reg_hold "$WARP_REG_GAP"
      rc=0
      break
    fi
    warp_reg_hold "$WARP_REG_PAUSE"
  done
  flock -u 8
  exec 8>&-
  return "$rc"
}

# True when WARP says it has no registration, so it cannot connect at all.
# warp_unregistered <warp-cli command and its options...>
warp_unregistered() {
  local status
  status="$("$@" status 2>&1)"
  case "${status,,}" in
    *"registration missing"* | *"missing registration"*) return 0 ;;
  esac
  return 1
}
