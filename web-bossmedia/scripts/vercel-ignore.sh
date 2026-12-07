#!/usr/bin/env bash
# Vercel "Ignored Build Step": exit 0 skips the build, exit 1 builds.
# Skips only when nothing in this app folder changed since the last
# deployed commit. When in doubt (first deploy, commit not in the
# shallow clone), it builds.
prev="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$prev" ] || ! git cat-file -e "${prev}^{commit}" 2>/dev/null; then
  echo "No previous deploy commit to compare, building."
  exit 1
fi
if git diff --quiet "$prev" HEAD -- .; then
  echo "No changes in $(basename "$PWD")/ since ${prev:0:7}, skipping build."
  exit 0
fi
echo "Changes in $(basename "$PWD")/ since ${prev:0:7}, building."
exit 1
