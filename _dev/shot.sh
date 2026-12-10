#!/usr/bin/env bash
# 临时截图工具：shot.sh <url> <out.png> [waitMs] [js] [w] [h]
export PWCLI="C:/Users/fuyou/.workbuddy/skills/playwright/scripts/playwright_cli.sh"
export PLAYWRIGHT_CLI_SESSION=lnc
cd "D:/project/personal/threeJs/long-night-caravan/_dev" || exit 1
URL="$1"; OUT="$2"; WAIT="${3:-800}"; JS="$4"; W="${5:-1600}"; H="${6:-900}"
"$PWCLI" open "$URL" >/dev/null 2>&1
"$PWCLI" resize "$W" "$H" >/dev/null 2>&1
"$PWCLI" goto "$URL" >/dev/null 2>&1
sleep "$(awk "BEGIN{print $WAIT/1000}")"
[ -n "$JS" ] && "$PWCLI" eval "$JS" 2>&1 | grep -A6 "### Result" | head -12
echo "== console errors =="
"$PWCLI" console error 2>&1 | grep -v "favicon" | grep -E "^\[|Error|error|THREE" | head -20
"$PWCLI" screenshot --filename "$PWD/$OUT" >/dev/null 2>&1
"$PWCLI" close >/dev/null 2>&1
ls -la "$PWD/$OUT" 2>/dev/null | awk '{print $5, $9}'
