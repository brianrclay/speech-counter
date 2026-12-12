#!/bin/bash
# Read-only discovery of Speech Count release checkouts. Run from any directory.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
candidates() {
    if [ "$#" -eq 0 ]; then
        if ! command -v mdfind >/dev/null; then
            echo 'Pass one or more project folders to search.' >&2
            return 2
        fi
        mdfind -0 -onlyin "$HOME" 'kMDItemFSName == "database-backup.*"c'
    else
        find "$@" -type d \( -name .git -o -name node_modules -o -name .netlify \) -prune -o \
            -type f -path '*/netlify/functions/database-backup.*' -print0
    fi
}
set -o pipefail
candidates "$@" | while IFS= read -r -d '' backup; do
    case "$backup" in
        */netlify/functions/database-backup.*) root=${backup%/netlify/functions/*} ;;
        *) continue ;;
    esac
    (
        cd "$root"
        [ -f capacitor.config.json ] && grep -Fq 'com.speechcounter.app' capacitor.config.json || exit 0
        printf 'Speech Count candidate %s\n' "$PWD"
        for name in account-delete analytics-policy auth-code auth-verify redeem-code sync; do
            if ! compgen -G "netlify/functions/$name.*" >/dev/null; then
                printf '  Check missing function %s\n' "$name"
            fi
        done
        if git apply --check "$here/speech-count-release.patch"; then
            echo '  Patch applies. Verify the backend and production deployment before publishing.'
        else
            echo '  Source differs. Review conflicting files before applying.'
        fi
    )
done
