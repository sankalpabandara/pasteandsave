#!/usr/bin/env bash
# Keeps a pool of independent Cloudflare WARP exits ready for YouTube.
#
# One WARP address was a single point of failure. YouTube refuses a WARP
# address from time to time, for lookups or for the video files alone, and
# whoever asked next was told the site was rate-limiting the server, while
# the swap that fixed it cut every download in progress.
#
# This runs several exits side by side: the server's own WARP (port 40000)
# plus WARP_POOL_SIZE containers of Cloudflare's official client, one exit
# each, on 127.0.0.1:40001 upwards. Every exit is tested with a real YouTube
# download, the smallest stream of a 19 second video. A refused exit is given
# a new registration, and with it a new address, until one passes, without
# touching any other exit, so nothing in progress is cut. The healthy exits
# are published in data/warp-pool.json, and the site sends each YouTube
# request through one of them; one that fails mid-request is reported back in
# data/warp-pool-suspect/ and tested here on the next run.
#
#   * * * * * /opt/pasteandsave/ops/warp-pool.sh >> /var/log/pasteandsave-warp-pool.log 2>&1

set -uo pipefail

APP_DIR="${APP_DIR:-/opt/pasteandsave}"
# Eight containers, nine exits with the host's. Measured on 2026-10-19 each
# container holds about 140 MB and 1 to 2% of a core while idle, on a box with
# 4 cores and 6 GB free, and every exit is one more address a site that turns
# one away can be asked from instead. Ports 40001 to 40008.
POOL_SIZE="${WARP_POOL_SIZE:-8}"
BASE_PORT="${WARP_POOL_BASE_PORT:-40001}"
IMAGE="pasteandsave-warp"
STATE_DIR="${WARP_POOL_STATE:-/var/lib/pasteandsave/warp-pool}"
POOL_FILE="${WARP_POOL_FILE:-$APP_DIR/data/warp-pool.json}"
# Outside the application directory, next to the pool's other state.
#
# These notes are written and deleted every minute. While they lived in
# data/ they sat inside the directory a production build copies into its
# output, and on 2026-11-26 one was deleted between the build listing it and
# copying it. The build died with ENOENT on a file it never needed, and the
# deploy was blocked until the next commit. Runtime scratch does not belong
# under the directory being built.
SUSPECT_DIR="${WARP_POOL_SUSPECT_DIR:-/var/lib/pasteandsave/warp-pool-suspect}"
# Notes from the site that YouTube answered a visitor through an exit
# (src/lib/proxy-pool.ts, markExitGood). One newer than the exit's last check
# counts as a passed test, so a busy exit is never tested at all.
GOOD_DIR="${WARP_POOL_GOOD_DIR:-$(dirname "$SUSPECT_DIR")/warp-pool-good}"
# A healthy exit is retested this often. Each test is a real YouTube request,
# and on 2026-12-12 these tests were most of the YouTube traffic from these
# addresses: about 950 a day against 73 from visitors, the same short download
# every half hour from each address. Hourly halves that. A refusal a visitor
# meets is reported by the site and tested at once, so nothing waits an hour.
CHECK_EVERY="${WARP_POOL_CHECK_EVERY:-3600}"
# New registrations tried for one refused exit before it waits for next time.
MAX_SWAPS="${WARP_POOL_MAX_SWAPS:-6}"
# How long an exit that is down rests before trying again. Every try is a new
# registration and a real YouTube request, so the pool works hard only while
# it is short of working exits: with none it tries on every run.
WANT_HEALTHY="${WARP_POOL_WANT_HEALTHY:-3}"
REST_SHORT="${WARP_POOL_REST_SHORT:-600}"
REST_LONG="${WARP_POOL_REST_LONG:-1800}"
TEST_URL="${WARP_TEST_URL:-https://www.youtube.com/watch?v=jNQXAC9IVRw}"
LOCK="${WARP_POOL_LOCK:-/tmp/pasteandsave-warp-pool.lock}"

stamp() { date "+%Y-%m-%d %H:%M:%S"; }
say() { echo "$(stamp) $*"; }

# shellcheck source=/dev/null
. "$(dirname "$0")/lib-alert.sh"
# shellcheck source=/dev/null
. "$(dirname "$0")/lib-warp.sh"

exec 9>"$LOCK"
flock -n 9 || exit 0

command -v docker >/dev/null 2>&1 || { say "docker is not installed, no pool"; exit 1; }
mkdir -p "$STATE_DIR" "$SUSPECT_DIR" "$(dirname "$POOL_FILE")"

JSR=()
[ -x "$APP_DIR/bin/deno" ] && JSR=(--js-runtimes "deno:$APP_DIR/bin/deno")

# 0 when YouTube serves a real video file through this proxy, 1 when it
# refuses (bot wall, rate limit, or 403 on the file), 2 for anything else,
# such as the exit not answering. --ignore-config and the app's own client
# choice, so this tests exactly what the site does.
youtube_ok() {
  local proxy="$1" out rc dir
  dir="$(mktemp -d)"
  out="$(timeout 120 "$APP_DIR/bin/yt-dlp" --ignore-config --proxy "$proxy" "${JSR[@]}" \
    --no-warnings --no-progress --extractor-args "youtube:player_client=default;skip=hls" \
    -f "worstaudio/worst" -o "$dir/t.%(ext)s" -- "$TEST_URL" 2>&1)"
  rc=$?
  find "$dir" -delete 2>/dev/null
  [ "$rc" -eq 0 ] && return 0
  case "$out" in
    *"not a bot"* | *"HTTP Error 429"* | *"HTTP Error 403"*) return 1 ;;
  esac
  return 2
}

# At least 2 MB/s through this exit. One exit passed every YouTube test while
# delivering 0.1 MB/s, and a 1080p download on it ran out of time; the test
# file is too small to notice. Measured against Cloudflare's own speed test.
MIN_SPEED="${WARP_POOL_MIN_SPEED:-2000000}"
fast_enough() {
  local speed
  speed="$(curl -s -o /dev/null -w '%{speed_download}' --max-time 15 -x "$1" \
    'https://speed.cloudflare.com/__down?bytes=5000000' 2>/dev/null || true)"
  speed="${speed%%.*}"
  [ -n "$speed" ] && [ "$speed" -ge "$MIN_SPEED" ]
}

exit_address() {
  local a
  for _ in 1 2 3 4 5; do
    a="$(curl -s --max-time 8 -x "$1" https://api64.ipify.org 2>/dev/null)"
    [ -n "$a" ] && { echo "$a"; return 0; }
    sleep 2
  done
  echo unknown
  return 1
}

block_of() {
  case "$1" in
    *:*) printf '%s\n' "$1" | cut -d: -f1-3 ;;
    *) printf '%s\n' "$1" ;;
  esac
}

# State per exit: "<healthy|down> <checked epoch> <exit address> <why it is down>".
read_state() { cat "$STATE_DIR/$1" 2>/dev/null || echo "down 0 unknown"; }
write_state() { printf '%s %s %s %s\n' "$2" "$(date +%s)" "$3" "${4:-}" >"$STATE_DIR/$1"; }

# why_down <test result> <exit address>, in the words the admin panel reads.
# An exit with no connection used to be shown as refused by YouTube, with the
# address it had before.
why_down() {
  case "$1" in
    1) echo refused ;;
    3) echo slow ;;
    *) if [ "$2" = unknown ]; then echo offline; else echo noanswer; fi ;;
  esac
}

# Seconds a down exit should wait, given how many others are working.
rest_for() {
  local n
  n="$(cat "$STATE_DIR"/* 2>/dev/null | grep -c '^healthy ')"
  if [ "$n" -eq 0 ]; then
    echo 0
  elif [ "$n" -lt "$WANT_HEALTHY" ]; then
    echo "$REST_SHORT"
  else
    echo "$REST_LONG"
  fi
}

# True when another healthy exit is already in this IPv6 /48. Every exit
# shares one IPv4 address and differs only in IPv6, so a site that judges by
# block would see two exits in one block as one visitor.
block_taken() {
  local self="$1" block="$2" f status checked addr why
  if [ -z "$block" ] || [ "$block" = unknown ]; then return 1; fi
  for f in "$STATE_DIR"/*; do
    [ -f "$f" ] || continue
    [ "$(basename "$f")" = "$self" ] && continue
    read -r status checked addr why <"$f"
    if [ "$status" = healthy ] && [ "$(block_of "$addr")" = "$block" ]; then return 0; fi
  done
  return 1
}
# New registrations spent looking for an unused block before settling for a
# shared one. None by default: on 2026-12-12 only about 1 new address in 15
# was accepted by YouTube, so a working one is never given up for its block.
SPREAD_TRIES="${WARP_POOL_SPREAD_TRIES:-0}"

# --- the image and the containers ------------------------------------------

image_changed=0
ensure_image() {
  local ctx="$APP_DIR/ops/warp-pool" sum have dir
  sum="$(cat "$ctx/Dockerfile" "$ctx/entrypoint.sh" | sha256sum | cut -c1-12)"
  have="$(docker image inspect -f '{{index .Config.Labels "ps.sum"}}' "$IMAGE:latest" 2>/dev/null || true)"
  [ "$have" = "$sum" ] && return 0
  dir="$(mktemp -d)"
  cp "$ctx/Dockerfile" "$ctx/entrypoint.sh" /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg "$dir/"
  if docker build -q --label "ps.sum=$sum" -t "$IMAGE:latest" "$dir" >/dev/null 2>&1; then
    say "built the WARP image ($sum)"
    image_changed=1
  else
    say "could not build the WARP image"
  fi
  find "$dir" -delete 2>/dev/null
}

ensure_container() {
  local name="$1" port="$2" running
  running="$(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null || echo missing)"
  if [ "$running" = true ] && [ "$image_changed" = 0 ]; then return 0; fi
  docker rm -f "$name" >/dev/null 2>&1
  if docker run -d --name "$name" --restart unless-stopped --memory 256m \
    --cap-add NET_ADMIN --sysctl net.ipv6.conf.all.disable_ipv6=0 \
    -p "127.0.0.1:$port:41000" "$IMAGE:latest" >/dev/null 2>&1; then
    say "$name started on port $port"
    write_state "$name" down unknown offline
    # A new container is tested on this run.
    touch "$SUSPECT_DIR/$name"
  else
    say "$name could not be started"
  fi
}

in_exit() { docker exec "$1" warp-cli --accept-tos "${@:2}"; }

connect_exit() {
  docker exec "$1" sh -c 'warp-cli --accept-tos mode proxy >/dev/null 2>&1 &&
    warp-cli --accept-tos proxy port 40000 >/dev/null 2>&1 &&
    warp-cli --accept-tos connect >/dev/null 2>&1'
}

new_registration() {
  warp_register replace in_exit "$1" && connect_exit "$1"
}

# Puts back an exit that has no registration. It cannot connect, and neither a
# rest nor a restart changes that. It is only connected again here, and tested
# when its turn comes.
restore_registration() {
  local name="$1" proxy="$2" status checked addr why
  warp_unregistered in_exit "$name" || return 0
  read -r status checked addr why <<<"$(read_state "$name")"
  if warp_register missing in_exit "$name" && connect_exit "$name"; then
    # The address it had went with the old registration.
    addr="$(exit_address "$proxy")"
    printf 'down %s %s untested\n' "$checked" "$addr" >"$STATE_DIR/$name"
    say "$name had no registration, it has one again ($addr)"
  else
    printf 'down %s unknown offline\n' "$checked" >"$STATE_DIR/$name"
    say "$name has no registration and Cloudflare gives none now, trying again next time"
  fi
}

# --- checking one exit -------------------------------------------------------

check() {
  local name="$1" proxy="$2" kind="$3" state status checked addr why since result
  state="$(read_state "$name")"
  read -r status checked addr why <<<"$state"
  since=$(( $(date +%s) - checked ))
  if [ ! -f "$SUSPECT_DIR/$name" ]; then
    if [ "$status" = healthy ]; then
      [ "$since" -lt "$CHECK_EVERY" ] && return 0
      if [ -f "$GOOD_DIR/$name" ] && [ "$(stat -c %Y "$GOOD_DIR/$name" 2>/dev/null || echo 0)" -gt "$checked" ]; then
        write_state "$name" healthy "$addr"
        return 0
      fi
    else
      [ "$since" -lt "$(rest_for)" ] && return 0
    fi
  fi
  find "$SUSPECT_DIR" -maxdepth 1 -name "$name" -delete 2>/dev/null

  addr="$(exit_address "$proxy")"
  youtube_ok "$proxy"
  result=$?
  # 3: YouTube answers, but too slowly to be worth sending anyone through.
  [ "$result" -eq 0 ] && ! fast_enough "$proxy" && result=3
  local spread=0
  if [ "$result" -eq 0 ]; then
    # Not yet carrying anyone (new, or coming back from down) and in a block
    # another exit already covers: worth a registration or two elsewhere.
    # A healthy exit in use is never re-registered for this, which would cut
    # downloads running through it.
    if [ "$kind" != host ] && [ "$status" != healthy ] && [ "$SPREAD_TRIES" -gt 0 ] &&
      block_taken "$name" "$(block_of "$addr")"; then
      result=4
    else
      [ "$status" = healthy ] || say "$name ($addr) is healthy"
      write_state "$name" healthy "$addr"
      return 0
    fi
  fi

  case "$result" in
    1)
      say "$name ($addr) refused by YouTube"
      ;;
    3) say "$name ($addr) answers but is too slow" ;;
    4)
      spread=1
      say "$name ($addr) shares a block with another exit, looking for its own"
      ;;
    *) say "$name ($addr) not answering" ;;
  esac
  # Out of use straight away, before any repair, which can take minutes.
  write_state "$name" down "$addr" "$(why_down "$result" "$addr")"
  publish

  if [ "$kind" = host ]; then
    # The server's own WARP belongs to warp-rotate.sh; leave it a note when
    # YouTube refused it. A slow one simply sits out until it is fast again.
    # A new file each time: the site owns data/, so never write through what is there.
    [ "$result" -eq 1 ] && rm -f "$APP_DIR/data/proxy-refused" &&
      (set -C; printf '%s pool\n' "$(date -u +%FT%TZ)" >"$APP_DIR/data/proxy-refused")
    return 1
  fi

  if [ "$result" -eq 2 ]; then
    if warp_unregistered in_exit "$name"; then
      warp_register missing in_exit "$name" && connect_exit "$name"
    else
      docker restart "$name" >/dev/null 2>&1
      sleep 10
    fi
  fi
  for try in $(seq 1 "$MAX_SWAPS"); do
    if [ "$result" -eq 1 ] || [ "$result" -eq 3 ] || [ "$result" -eq 4 ] || [ "$try" -gt 1 ]; then
      if ! new_registration "$name"; then
        # Testing an exit with no connection says nothing, and asking again
        # now only makes the wait longer.
        write_state "$name" down unknown offline
        say "$name could not be given a new registration, resting"
        return 1
      fi
    fi
    addr="$(exit_address "$proxy")"
    # Every new address is tested. Skipping those in a block YouTube had
    # refused emptied the pool on 2026-12-12: all twelve blocks were on the
    # list, while addresses inside them still worked.
    if [ "$kind" != host ] && [ "$spread" -le "$SPREAD_TRIES" ] && [ "$spread" -gt 0 ] &&
      [ "$try" -lt "$MAX_SWAPS" ] && block_taken "$name" "$(block_of "$addr")"; then
      if [ "$spread" -lt "$SPREAD_TRIES" ]; then
        spread=$((spread + 1))
        say "$name new address $addr shares a block too, trying again"
        result=4
        continue
      fi
      # Out of tries for a block of its own; a shared one still adds capacity.
      say "$name keeps $addr in a shared block"
      spread=$((SPREAD_TRIES + 1))
    fi
    youtube_ok "$proxy"
    result=$?
    [ "$result" -eq 0 ] && ! fast_enough "$proxy" && result=3
    if [ "$result" -eq 0 ]; then
      write_state "$name" healthy "$addr"
      say "$name has a new address $addr, YouTube answers"
      return 0
    fi
    [ "$result" -eq 3 ] && say "$name new address $addr is too slow, trying again"
    sleep 3
  done
  write_state "$name" down "$addr" "$(why_down "$result" "$addr")"
  say "$name still has no working address after $MAX_SWAPS tries, resting"
  return 1
}

# --- publishing ----------------------------------------------------------------

members=()
publish() {
  local tmp="$POOL_FILE.tmp" first=1 entry name proxy status checked addr why
  rm -f "$tmp"
  set -C
  {
    printf '{"updatedAt":%s,"members":[' "$(date +%s)"
    for entry in "${members[@]}"; do
      name="${entry%%|*}"
      proxy="${entry#*|}"
      read -r status checked addr why <<<"$(read_state "$name")"
      [ "$first" = 1 ] || printf ','
      first=0
      printf '{"name":"%s","proxy":"%s","healthy":%s,"exit":"%s","checkedAt":%s,"why":"%s"}' \
        "$name" "$proxy" "$([ "$status" = healthy ] && echo true || echo false)" "$addr" "$checked" "$why"
    done
    printf ']}\n'
  } >"$tmp" && mv -f "$tmp" "$POOL_FILE"
  set +C
}

# --- the run -------------------------------------------------------------------

proxy_setting="$(grep -E '^YTDLP_PROXY=' "$APP_DIR/.env.local" 2>/dev/null | head -n1 | cut -d= -f2- | tr -d "\"'")"
case "$proxy_setting" in
  socks5*://127.0.0.1:40000 | socks5*://localhost:40000) members+=("host|socks5h://127.0.0.1:40000") ;;
esac

ensure_image
for i in $(seq 1 "$POOL_SIZE"); do
  ensure_container "ps-warp-$i" $((BASE_PORT + i - 1))
  members+=("ps-warp-$i|socks5h://127.0.0.1:$((BASE_PORT + i - 1))")
done
publish

# Every exit is connected before any is tested. A test and the swaps after it
# take minutes, and an exit with no registration need not wait for either.
for entry in "${members[@]}"; do
  name="${entry%%|*}"
  [ "$name" = host ] && continue
  read -r status _ <<<"$(read_state "$name")"
  [ "$status" = healthy ] || restore_registration "$name" "${entry#*|}"
done
publish

for entry in "${members[@]}"; do
  name="${entry%%|*}"
  kind=container
  [ "$name" = host ] && kind=host
  check "$name" "${entry#*|}" "$kind"
  # Published after each, so the site learns of a healthy exit as soon as it
  # exists rather than at the end of a long run.
  publish
done

healthy="$(grep -o '"healthy":true' "$POOL_FILE" | wc -l)"
if [ "$healthy" -eq 0 ]; then
  send_alert "WARP pool has no healthy exit" \
    "None of the ${#members[@]} WARP exits passes a YouTube download test. YouTube downloads will fail until one does. The pool keeps retrying every minute."
fi
