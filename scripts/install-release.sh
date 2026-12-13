#!/usr/bin/env bash
set -euo pipefail
umask 077
root=${1:?Deployment root required}
staging=$(pwd -P)
case "$staging" in "$root"/.incoming.*) ;; *) exit 2;; esac
mkdir -p "$root/releases" "$root/deploy" "$root/private" "$root/runtime"
exec 9>"$root/runtime/backend.lock"
flock -w 60 9
sha256sum -c backend.sha256 > verify.log
release=$(sha256sum backend.sha256 | cut -d ' ' -f 1)
target="$root/releases/$release"
if [[ -f $root/runtime/backend.pid && $(readlink -f "$root/current") != "$target" ]]; then
  read -r pid < "$root/runtime/backend.pid"
  if [[ $pid =~ ^[1-9][0-9]*$ && $(readlink -e "/proc/$pid/exe" || true) == "$root"/releases/*/vb/bin/server ]]; then
    echo "Backend still running. Keep the current release until an approved maintenance window." >&2
    exit 1
  fi
fi
if [[ ! -e $target ]]; then
  make -C vb clean
  make -C vb all > build.log 2>&1 || { tail -60 build.log >&2; exit 1; }
  if grep -n 'warning:' build.log; then exit 1; fi
  test -x vb/bin/server
  test -x vb/bin/client
  mkdir "$staging/release"
  cp -a scripts "$staging/release/"
  mv vb backend.sha256 verify.log build.log "$staging/release/"
  mv -T "$staging/release" "$target"
else
  # Recover release metadata from early staging runs where scripts were installed
  # under deploy but omitted from the release tree.
  if [[ ! -e $target/scripts ]]; then
    cmp "$target/backend.sha256" backend.sha256
    cp -a scripts "$target/scripts"
  fi
  (cd "$target"; sha256sum -c backend.sha256 >/dev/null; test -x vb/bin/server; test -x vb/bin/client)
fi
if [[ -f questions.json ]]; then
  sha256sum -c questions.sha256
  if [[ -e $root/private/questions.json ]]; then
    cmp questions.json "$root/private/questions.json"
    cmp questions.sha256 "$root/private/questions.sha256"
  else
    install -m 600 questions.json "$root/private/questions.json"
    install -m 600 questions.sha256 "$root/private/questions.sha256"
  fi
  rm -- questions.json questions.sha256
fi
for script in backend.sh database.py; do
  install -m 700 "scripts/$script" "$root/deploy/.$script.next"
  mv -T "$root/deploy/.$script.next" "$root/deploy/$script"
done
ln -s "$target" "$staging/current"
mv -T "$staging/current" "$root/current"
echo "release=$release binary=$target/vb/bin/server"
