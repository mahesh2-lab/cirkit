#!/usr/bin/env bash
# Run via SSH as the dedicated compiler user. Never execute as root.
set -Eeuo pipefail
umask 077
[[ "$(id -un)" == cirkit-compiler && "$(id -u)" != 0 ]] || { echo 'Compiler deployment requires the dedicated rootless user.'; exit 1; }
release="${1:-}"
image="${2:-}"
[[ "$release" =~ ^[a-f0-9]{64}$ && "$image" =~ ^ghcr\.io/[a-z0-9-]+/cirkit-compiler:${release}$ ]] || { echo 'Invalid compiler release or image.'; exit 1; }
root="$HOME/.local/share/cirkit-compiler"
incoming="$root/incoming"
target="$root/releases/$release"
service=cirkit-compiler.service
install -d -m 700 "$root/releases"
[[ ! -e "$root/current" || -L "$root/current" ]] || { echo 'The compiler current path must be a symlink.'; exit 1; }
[[ "$(podman info --format '{{.Host.Security.Rootless}}')" == true ]] || { echo 'Rootless Podman is required.'; exit 1; }
systemctl --user cat "$service" >/dev/null || { echo 'Install docs/cirkit-compiler.service and enable user lingering first.'; exit 1; }
cmp -s "$incoming/cirkit-compiler.service" "$HOME/.config/systemd/user/cirkit-compiler.service" || { echo 'Install the matching compiler service unit and reload the user daemon before deploying.'; exit 1; }
[[ -f "$HOME/.config/cirkit/compiler.env" ]] || { echo 'Missing compiler service environment file.'; exit 1; }

# A successfully verified release is recorded only after real firmware tests pass.
previous="$(cat "$root/deployed-release" 2>/dev/null || true)"
if [[ "$previous" == "$release" && "$(readlink "$root/current" || true)" == "$target" ]] &&
   systemctl --user is-active --quiet "$service" && podman image exists "$image"; then
  echo "Compiler release unchanged: $release (no pull or restart)."
  exit 0
fi

# Keep the previous image and runner intact until the new deployment passes.
authfile="$HOME/.config/containers/auth.json"
if [[ -f "$authfile" ]]; then
  podman pull --authfile "$authfile" "$image"
else
  podman pull "$image"
fi
install -d -m 700 "$target"
install -m 600 "$incoming/compiler-runner.mjs" "$target/compiler-runner.mjs"
install -m 600 "$incoming/verify-compiler-runner.mjs" "$target/verify-compiler-runner.mjs"
printf 'MCU_COMPILER_IMAGE=%s\n' "$image" > "$target/image.env"
node --check "$target/compiler-runner.mjs"
node --check "$target/verify-compiler-runner.mjs"

switch_current() {
  ln -s "$1" "$root/current.next.$$"
  mv -Tf "$root/current.next.$$" "$root/current"
}
switched=false
rollback() {
  status=$?
  trap - EXIT
  if [[ "$status" != 0 && "$switched" == true ]]; then
    echo 'Compiler verification failed; restoring previous verified release.' >&2
    if [[ "$previous" =~ ^[a-f0-9]{64}$ && "$previous" != "$release" && -f "$root/releases/$previous/image.env" ]]; then
      if switch_current "$root/releases/$previous" && systemctl --user restart "$service" && systemctl --user is-active --quiet "$service"; then
        echo "Restored previous compiler release $previous." >&2
      else
        echo 'Compiler rollback could not restart the previous service; manual recovery required.' >&2
      fi
    else
      systemctl --user stop "$service" || true
      echo 'No previous verified release is available; stopped the failed compiler.' >&2
    fi
  fi
  exit "$status"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
switch_current "$target"
switched=true
systemctl --user restart "$service"
pid="$(systemctl --user show "$service" --property=MainPID --value)"
node "$target/verify-compiler-runner.mjs" --service-pid "$pid" "$image"
[[ "$(systemctl --user show "$service" --property=MainPID --value)" == "$pid" ]]
printf '%s\n' "$release" > "$root/deployed-release.next"
mv -f "$root/deployed-release.next" "$root/deployed-release"
switched=false
echo "Compiler deployed and verified: $release"
