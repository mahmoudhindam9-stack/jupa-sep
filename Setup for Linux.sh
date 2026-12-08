#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cat > "$SCRIPT_DIR/.hidden" <<'EOF'
package.json
package-lock.json
tsconfig.json
vercel.json
metadata.json
node_modules
dist
EOF
exec bash "$SCRIPT_DIR/installer/linux-installer.sh" "$@"
