#!/usr/bin/env bash
#  End-to-end test of MUD clients over TLS (build_mud_clients.md) on one
#  machine: the control plane with its MUD gate, and frps, from generated
#  configs; an honest agent with a MUD proxy to a stand-in MUD; dishonest
#  MUD proxies.
#
#  Everything listens on 127.0.0.1 only, on ports of its own (17xxx, and
#  the gate on 14443), with a certificate made for the test.
#
#  Needs: node 24+, openssl, and frps and frpc (set BIN to their directory).
#
#    BIN=~/dev/hub-spike hub/test/e2e_mud.sh

set -u
HERE=$(cd "$(dirname "$0")" && pwd)
CONTROL="$HERE/../control"
BIN=${BIN:?set BIN to the directory holding frps and frpc}

HUB_FRPS_ADMIN_PASSWORD=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
export HUB_FRPS_ADMIN_PASSWORD

WORK=$(mktemp -d /tmp/hub-e2e-mud.XXXXXX)
PIDS=()
cleanup() {
    for pid in "${PIDS[@]}"; do kill "$pid" 2>/dev/null; done
    wait 2>/dev/null
}
trap cleanup EXIT

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf '  FAIL  %s\n' "$1"; }
check() { # description expected actual
    if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (expected $2, got $3)"; fi
}
has() { # description pattern text
    if printf '%s' "$3" | grep -qE "$2"; then ok "$1"; else bad "$1 (got: $(printf '%s' "$3" | head -c 200))"; fi
}
lacks() { # description pattern text
    if printf '%s' "$3" | grep -qE "$2"; then bad "$1 (got: $(printf '%s' "$3" | head -c 200))"; else ok "$1"; fi
}

MUD_PORT=17999
GATE=14443
CONNECT=17480

echo "== setup in $WORK"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 \
    -subj /CN=hub.test -addext subjectAltName=DNS:hub.test \
    -keyout "$WORK/tls.key" -out "$WORK/tls.crt" >/dev/null 2>&1
cat > "$WORK/hub.json" <<EOF
{
    "domain": "hub.test",
    "database": "$WORK/hub.sqlite",
    "control": { "port": 17200 },
    "site": { "port": 17210, "publicUrl": "http://127.0.0.1:17210", "signingKey": "$WORK/signing.json" },
    "hubAccount": { "callbackPort": 17220 },
    "tunnel": {
        "publicAddr": "127.0.0.1", "bindPort": 17000, "vhostHttpPort": 17080, "adminPort": 17400,
        "tlsCertFile": "$WORK/tls.crt", "tlsKeyFile": "$WORK/tls.key"
    },
    "directory": { "enabled": false },
    "observedStatus": { "enabled": false },
    "mudClients": { "enabled": true, "port": $GATE, "connectPort": $CONNECT, "boards": ["testbbs"] }
}
EOF
hub() { node "$CONTROL/src/cli.ts" --config "$WORK/hub.json" "$@"; }
probe() { node "$HERE/mud_probe.ts" "$@" 2>&1; }
start() { # name command...
    local name=$1; shift
    (cd "$WORK" && exec "$@" >"$WORK/$name.log" 2>&1) &
    PIDS+=($!)
}

hub frps-config >"$WORK/frps.toml"
has "frps gets the gate's tcpmux port" "^tcpmuxHTTPConnectPort = $CONNECT\$" "$(cat "$WORK/frps.toml")"
SYSOP=did:plc:aaaaaaaaaaaaaaaaaaaaaaaa
TOKEN=$(hub add testbbs --sysop $SYSOP --out "$WORK/agent.toml" | sed -n 's/^Token (shown once): //p')
OTHER=$(hub add other --sysop did:plc:bbbbbbbbbbbbbbbbbbbbbbbb --out "$WORK/agent-other.toml" | sed -n 's/^Token (shown once): //p')
[ -n "$TOKEN" ] && [ -n "$OTHER" ] && ok "registered two BBSes" || bad "registered two BBSes"
#  the agent trusts the test's certificate, in place of the system's
sed -i "s|^transport.tls.useSystemCa = true|transport.tls.trustedCaFile = \"$WORK/tls.crt\"|" "$WORK/agent.toml"
hub mud proxy testbbs "awake mud" $MUD_PORT >>"$WORK/agent.toml"
has "the MUD proxy's lines for the agent" '^type = "tcpmux"' "$(cat "$WORK/agent.toml")"

#  the stand-in MUD: a greeting, then everything echoed back
cat > "$WORK/mud.js" <<'EOF'
require('node:net').createServer(s => {
    s.write('Welcome to the stand-in MUD\r\n');
    s.on('data', d => s.write(d));
    s.on('error', () => {});
}).listen(Number(process.argv[2]), '127.0.0.1');
EOF
start mud node "$WORK/mud.js" $MUD_PORT
start control node "$CONTROL/src/main.ts" "$WORK/hub.json"
sleep 2
start frps "$BIN/frps" -c "$WORK/frps.toml"
sleep 1
start agent "$BIN/frpc" -c "$WORK/agent.toml"
SECONDS=0
while [ $SECONDS -lt 15 ] && [ "$(probe routes "$WORK/hub.sqlite" testbbs)" != "awake mud" ]; do sleep 1; done
check "the hub knows testbbs's MUD proxy is up" "awake mud" "$(probe routes "$WORK/hub.sqlite" testbbs)"
check "frps's tcpmux port is on this machine only" 1 "$(ss -ltn | grep -c "127.0.0.1:$CONNECT ")"
check "the gate listens" 1 "$(ss -ltn | grep -c "127.0.0.1:$GATE ")"

echo "== through frps"
OUT=$(probe connect $CONNECT testbbs.hub.test "awake mud")
has "a CONNECT for testbbs's portal reaches its MUD" "200 OK" "$OUT"
has "and the MUD answers, both ways" "stand-in MUD.*ping" "$(printf '%s' "$OUT" | tr -d '\n')"
OUT=$(probe connect $CONNECT testbbs.hub.test "other portal")
has "another portal's name reaches nothing" "404" "$OUT"
lacks "and not the MUD" "stand-in MUD" "$OUT"
OUT=$(probe connect $CONNECT other.hub.test "awake mud")
has "another board's name reaches nothing" "404" "$OUT"

echo "== the gate"
KEY=$(probe key "$WORK/hub.sqlite" testbbs "awake mud" $SYSOP)
OUT=$(probe gate $GATE "$KEY")
has "TLS, then the gate asks for a key" "hub.test MUD gate.*Your MUD key: " "$(printf '%s' "$OUT" | tr -d '\n')"
#  no map here (no AT network): the site's check says so, and the gate
#  goes no further
has "a good key is checked with the site" 'no portal called "awake mud"' "$OUT"
lacks "and goes no further" "stand-in MUD" "$OUT"
OUT=$(probe gate $GATE mud_wrongwrongwrongwrongwrongwrongwr)
has "a wrong key is refused" "isn't a MUD key here" "$OUT"
grep -q "kept from testbbs/awake mud" "$WORK/control.log" && ok "the hub logs who was kept out" || bad "the hub logs who was kept out"

echo "== dishonest MUD proxies"
attack() { # name user token reason toml-proxy-body
    cat >"$WORK/attack-$1.toml" <<EOF
serverAddr = "127.0.0.1"
serverPort = 17000
user = "$2"
metadatas.token = "$3"
loginFailExit = true
transport.tls.enable = true
log.to = "$WORK/attack-$1.log"

[[proxies]]
name = "p-$1"
type = "tcpmux"
multiplexer = "httpconnect"
localPort = $MUD_PORT
$5
EOF
    timeout 6 "$BIN/frpc" -c "$WORK/attack-$1.toml" >/dev/null 2>&1
    if grep -qiE "$4" "$WORK/attack-$1.log"; then ok "refused: $1"; else bad "refused: $1 ($(grep -E 'error|success' "$WORK/attack-$1.log" | tail -1 | cut -c25-140))"; fi
}
attack notallowed other "$OTHER" "take MUD clients" 'subdomain = "other"
routeByHTTPUser = "awake mud"'
attack steal testbbs "$TOKEN" "not this BBS" 'subdomain = "other"
routeByHTTPUser = "awake mud"'
attack customdomain testbbs "$TOKEN" "custom_domains" 'customDomains = ["testbbs.hub.test"]
routeByHTTPUser = "awake mud"'
attack noroute testbbs "$TOKEN" "names its portal" 'subdomain = "testbbs"'
attack password testbbs "$TOKEN" "http_user" 'subdomain = "testbbs"
routeByHTTPUser = "awake mud"
httpUser = "x"
httpPassword = "y"'
#  still served by the honest proxy only
OUT=$(probe connect $CONNECT testbbs.hub.test "awake mud")
has "testbbs's MUD still answers" "stand-in MUD" "$OUT"

echo
echo "== $PASS passed, $FAIL failed"
[ $FAIL -eq 0 ] && rm -rf "$WORK" || echo "logs kept in $WORK"
[ $FAIL -eq 0 ]
