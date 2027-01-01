#!/usr/bin/env bash
# Deploys new commits without taking the site down.
#
# The previous version pulled, rebuilt in place and restarted. Rebuilding in
# place meant the running app was reading a half-written .next directory, so
# every deploy produced a window where visitors got slow pages or timeouts.
# This builds first, swaps the finished build in, and only then reloads.
#
#   */2 * * * * /opt/pasteandsave/ops/auto-deploy.sh >> /var/log/pasteandsave-deploy.log 2>&1

set -uo pipefail

APP_DIR="${APP_DIR:-/opt/pasteandsave}"
APP_NAME="${APP_NAME:-pasteandsave}"
BRANCH="${BRANCH:-main}"
LOCK="/tmp/pasteandsave-deploy.lock"

stamp() { date "+%Y-%m-%d %H:%M:%S"; }

# shellcheck source=/dev/null
. "$(dirname "$0")/lib-alert.sh"
alert() { send_alert "$1" "$2"; }
# shellcheck source=/dev/null
. "$(dirname "$0")/lib-app.sh"

# The health check has to ask the port the app really listens on. It used to
# be hardcoded to 3000, and after the app moved to 4100 every deploy built,
# checked an empty port, called the new version broken and rolled it back. A
# guess is worse than stopping, so an unknown port stops the deploy.
if ! HEALTH_URL="$(app_health_url)"; then
  echo "$(stamp) cannot read the app's port from $APP_DIR/ecosystem.config.js, not deploying"
  alert "deploy blocked: app port unknown" \
    "auto-deploy could not read the port from $APP_DIR/ecosystem.config.js, so it cannot check a new build. Set HEALTH_URL in the crontab or restore the file."
  exit 1
fi

# Never let two deploys overlap.
exec 9>"$LOCK"
flock -n 9 || { echo "$(stamp) another deploy is running, skipping"; exit 0; }

cd "$APP_DIR" || exit 1

git fetch origin "$BRANCH" --quiet || { echo "$(stamp) fetch failed"; exit 1; }
local_sha="$(git rev-parse HEAD)"
remote_sha="$(git rev-parse "origin/$BRANCH")"
[ "$local_sha" = "$remote_sha" ] && exit 0

echo "$(stamp) deploying ${local_sha:0:8} -> ${remote_sha:0:8}"

# The build goes into a fresh directory and is swapped in when it succeeds.
#
# This used to copy .next aside and then build straight over the original. Two
# problems with that. The running app reads .next while it is being rewritten,
# and a build inherited its predecessor's leftovers: after moving from Next 16.2
# to 16.3 the server answered /terms, /privacy and /extension with "the client
# reference manifest for route ... does not exist", because output from both
# versions was sitting in the same directory. A failed build also had to be
# undone by copying the backup back, which is work that only exists because the
# live directory was touched at all.
#
# Nothing touches .next now until there is a complete build to put there.
BUILD_DIR=".next.build"
rm -rf "$BUILD_DIR"

git reset --hard "origin/$BRANCH" --quiet || { echo "$(stamp) checkout failed"; exit 1; }

# --include=dev is not optional here. typescript and @tailwindcss/postcss are
# build-time tools, and this box runs with NODE_ENV=production, which makes
# npm skip devDependencies on its own — a plain `npm ci` installs a tree that
# cannot build. The runtime bundle stays lean regardless, because
# output: standalone copies only what the server actually needs.
#
# Only when the dependencies actually changed. npm ci empties node_modules
# before it refills it, and the running server reads its code from that same
# folder, lazily, as requests arrive. So every deploy used to spend most of a
# minute answering 5xx to whoever asked for a page whose code had not been
# loaded yet. On 2026-11-26 Googlebot asked during that window, got the
# error, and refused to index the page it was testing. Most deploys change no
# dependency at all, so most deploys no longer need to take that risk.
lockfile_changed() { ! git diff --quiet "$local_sha" "$remote_sha" -- package-lock.json package.json; }
if ! lockfile_changed && [ -d node_modules/next ] && [ -d node_modules/typescript ]; then
  echo "$(stamp) dependencies unchanged, keeping the installed tree"
elif ! npm ci --include=dev --silent 2>/dev/null; then
  npm install --include=dev --silent || {
    echo "$(stamp) dependency install failed"
    alert "deploy blocked: dependency install failed" \
      "npm could not install dependencies in $APP_DIR, so ${remote_sha:0:8} was not deployed. The previous version is still serving."
    exit 1
  }
fi

if ! NEXT_DIST_DIR="$BUILD_DIR" npx next build >/tmp/ps-build.log 2>&1; then
  echo "$(stamp) BUILD FAILED, keeping the running version"
  tail -n 20 /tmp/ps-build.log
  # Deliberately no git revert here. Reverting also rolls back this script and
  # everything else in ops/, so a deploy broken by a bad build could not
  # deploy its own fix: every cycle pulled the fix, failed, and threw it away.
  # The checkout stays at the new commit, and the running build was never
  # touched, so there is nothing to restore.
  rm -rf "$BUILD_DIR"
  alert "deploy blocked: build failed" \
    "Commit ${remote_sha:0:8} does not build, so the site is still serving the previous build. Push a fix and it will deploy on the next cycle. Last lines of the build log:
$(tail -n 12 /tmp/ps-build.log)"
  exit 1
fi

# Swap the finished build in. Renames, not copies, so the directory is never
# half replaced, and the previous one is kept for a cycle.
rm -rf .next.previous
[ -d .next ] && mv .next .next.previous
mv "$BUILD_DIR" .next
# The site runs as its own user and writes its caches into the build.
if id pasteandsave >/dev/null 2>&1; then chown -R pasteandsave:pasteandsave .next; fi

pm2 reload "$APP_NAME" --update-env >/dev/null 2>&1 || pm2 restart "$APP_NAME" --update-env >/dev/null 2>&1

# Give the new process a moment, then confirm it actually serves traffic.
for i in $(seq 1 10); do
  sleep 3
  code="$(http_status "$HEALTH_URL")"
  if [ "$code" = "200" ]; then
    echo "$(stamp) deployed ${remote_sha:0:8} and healthy"
    rm -rf .next.previous
    exit 0
  fi
done

echo "$(stamp) new version is not healthy, rolling back to ${local_sha:0:8}"
alert "deploy rolled back" \
  "Commit ${remote_sha:0:8} built but did not answer the health check, so the site was put back on ${local_sha:0:8}."
git reset --hard "$local_sha" --quiet
if [ -d .next.previous ]; then
  rm -rf .next
  mv .next.previous .next
fi
pm2 reload "$APP_NAME" --update-env >/dev/null 2>&1 || pm2 restart "$APP_NAME" >/dev/null 2>&1
echo "$(stamp) rolled back"
exit 1
