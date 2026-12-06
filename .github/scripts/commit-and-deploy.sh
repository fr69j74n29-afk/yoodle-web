#!/usr/bin/env bash
# Commits ./app-version.json to <branch> as github-actions[bot] and starts "Deploy site" (used by live-update.yml).
#   commit-and-deploy.sh <branch> "<message>" [nodeploy]
# Pushes made with the Actions token don't start other workflows, so the deploy is started here.
set -euo pipefail
branch="$1"; msg="$2"; mode="${3:-}"
git config user.name "github-actions[bot]"
git config user.email "41898283+github-actions[bot]@users.noreply.github.com"
if git diff --quiet -- app-version.json; then
  echo "$branch: app-version.json already says that; nothing to commit."
else
  git add app-version.json
  git commit -q -m "$msg"
  if ! git push -q origin "HEAD:$branch"; then
    echo "Couldn't push to $branch (branch rules?). Change app-version.json on $branch by hand: see the step's log for the bundle." | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
    git show HEAD -- app-version.json
    exit 1
  fi
  echo "$branch: committed \"$msg\""
fi
if [ "$mode" != "nodeploy" ]; then gh workflow run deploy.yml --ref main; echo "Started Deploy site."; fi
