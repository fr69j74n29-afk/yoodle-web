#!/usr/bin/env bash
# Sets "bundle" in ./app-version.json (used by .github/workflows/live-update.yml).
#   set-app-bundle.sh '{"version":"1.0.3","url":"…","checksum":"…","min_native":"1.0"}'   or   set-app-bundle.sh null
# Refuses when the file uses "bundles" (one update per app version): that needs a hand edit.
set -euo pipefail
B="$1" node -e '
  const fs = require("fs"), f = "app-version.json";
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  if (j.bundles && Object.keys(j.bundles).length) {
    console.error("app-version.json uses \"bundles\" (more than one app version): edit it by hand.");
    process.exit(1);
  }
  const b = JSON.parse(process.env.B);
  if (b !== null && !(b.version && b.url && /^[0-9a-f]{64}$/.test(b.checksum || "") && b.min_native)) {
    console.error("Not a valid bundle: " + process.env.B);
    process.exit(1);
  }
  j.bundle = b;
  fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n");
'
