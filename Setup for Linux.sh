#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/app/installer/linux-installer.sh" ]; then
  exec bash "$SCRIPT_DIR/app/installer/linux-installer.sh" "$@"
fi
cat > "$SCRIPT_DIR/.hidden" <<'EOF'
package.json
package-lock.json
vercel.json
metadata.json
.env.example
.gitignore
.hidden
node_modules
dist
EOF
exec bash "$SCRIPT_DIR/installer/linux-installer.sh" "$@"
