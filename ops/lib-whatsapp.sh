#!/usr/bin/env bash
# Says when our WhatsApp number is gone.
#
# The stickers and the Status videos go out through a spare number that is
# linked the way WhatsApp Web is (ops/wabot). WhatsApp can end that at any
# time, and did on 2027-01-01, seconds after a video. Only somebody with the
# phone can link it again, and until this was here nobody was told. Sourced by
# health-watchdog.sh, which already runs every two minutes; alerts go through
# lib-alert.sh.
#
# The bot writes bot-status.json once a minute, also while it is logged out.

WHATSAPP_STATUS="${WHATSAPP_STATUS:-${STICKER_STORE_DIR:-/var/lib/pasteandsave/stickers}/bot-status.json}"
# There while our WhatsApp is away for any other reason, as old as that is.
WHATSAPP_AWAY="${WHATSAPP_AWAY:-/var/lib/pasteandsave/whatsapp-away}"
# A lost connection mostly comes back by itself within seconds.
WHATSAPP_AWAY_MIN="${WHATSAPP_AWAY_MIN:-15}"

WHATSAPP_REMOVED="WhatsApp removed our number"

# "ready", "removed", or a few words on what else is wrong.
whatsapp_state() {
  node -e '
    const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const fresh = Date.now() - s.updatedAt < 5 * 60 * 1000;
    if (!fresh) console.log("the bot is not running");
    else if (s.ready === true) console.log("ready");
    else if (s.reason === "disconnected 401") console.log("removed");
    else console.log(String(s.reason).replace(/[^a-z0-9 ]/gi, "").slice(0, 60) || "no reason given");
  ' "$WHATSAPP_STATUS" 2>/dev/null || echo "its status cannot be read"
}

check_whatsapp() {
  # A server without the bot.
  [ -f "$WHATSAPP_STATUS" ] || return 0

  local state since
  state="$(whatsapp_state)"
  case "$state" in
    ready)
      rm -f "$WHATSAPP_AWAY"
      # So that the next time is told at once, however soon it comes.
      forget_alert "$WHATSAPP_REMOVED"
      ;;
    removed)
      # Once, and again every day until somebody has done it.
      ALERT_COOLDOWN_MIN=1440 send_alert "$WHATSAPP_REMOVED" \
        "Stickers and Status videos cannot be sent until the number is linked again with the spare phone. Until then the sticker maker gives an MP4, and people share the campaign video straight from the page. The steps are in ops/wabot/README.md, Linking the spare number."
      ;;
    *)
      [ -f "$WHATSAPP_AWAY" ] || touch "$WHATSAPP_AWAY"
      since="$(stat -c %Y "$WHATSAPP_AWAY" 2>/dev/null || date +%s)"
      [ $((($(date +%s) - since) / 60)) -ge "$WHATSAPP_AWAY_MIN" ] || return 0
      ALERT_COOLDOWN_MIN=1440 send_alert "our WhatsApp is not working" \
        "It has been away for more than $WHATSAPP_AWAY_MIN minutes: $state. It can come back by itself. If it does not, look at: pm2 logs pasteandsave-wabot"
      ;;
  esac
}
