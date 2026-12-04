#!/usr/bin/env bash
#  End-to-end test of a resource node (build_resource_nodes.md, step 3) on
#  one machine: the control plane and frps, from generated configs; a node
#  program serving a folder, with its tunnel agent from the hub's config;
#  its owner and someone else asking the hub's site for its files; a node's
#  token trying a board's proxies.
#
#  Everything listens on 127.0.0.1 only, on ports of its own (17xxx), with
#  a certificate made for the test.
#
#  Needs: node 24+, openssl, curl, and frps and frpc (set BIN to their
#  directory).
#
#    BIN=~/dev/hub-spike hub/test/e2e_node.sh

set -u
HERE=$(cd "$(dirname "$0")" && pwd)
CONTROL="$HERE/../control"
NODE="$HERE/../../node"
BIN=${BIN:?set BIN to the directory holding frps and frpc}

HUB_FRPS_ADMIN_PASSWORD=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
export HUB_FRPS_ADMIN_PASSWORD

WORK=$(mktemp -d /tmp/hub-e2e-node.XXXXXX)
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

NODE_PORT=17830
SITE=http://127.0.0.1:17210
OWNER=did:plc:aaaaaaaaaaaaaaaaaaaaaaaa
OTHER=did:plc:bbbbbbbbbbbbbbbbbbbbbbbb

echo "== setup in $WORK"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 \
    -subj /CN=hub.test -addext subjectAltName=DNS:hub.test \
    -keyout "$WORK/tls.key" -out "$WORK/tls.crt" >/dev/null 2>&1
cat > "$WORK/hub.json" <<EOF
{
    "domain": "hub.test",
    "database": "$WORK/hub.sqlite",
    "control": { "port": 17200 },
    "site": { "port": 17210, "publicUrl": "$SITE", "signingKey": "$WORK/signing.json" },
    "hubAccount": { "callbackPort": 17220 },
    "tunnel": {
        "publicAddr": "127.0.0.1", "bindPort": 17000, "vhostHttpPort": 17080, "adminPort": 17400,
        "tlsCertFile": "$WORK/tls.crt", "tlsKeyFile": "$WORK/tls.key"
    },
    "directory": { "enabled": false },
    "observedStatus": { "enabled": false },
    "nodes": { "enabled": true }
}
EOF
hub() { node "$CONTROL/src/cli.ts" --config "$WORK/hub.json" "$@"; }
db() { # SQL: a query prints its rows, anything else is run
    node -e '
        const { DatabaseSync } = require("node:sqlite");
        const d = new DatabaseSync(process.argv[1]);
        d.exec("PRAGMA busy_timeout = 5000");
        if (/^\s*select/i.test(process.argv[2])) {
            for (const r of d.prepare(process.argv[2]).all()) console.log(Object.values(r).join("|"));
        } else d.exec(process.argv[2]);
    ' "$WORK/hub.sqlite" "$1"
}
start() { # name command...
    local name=$1; shift
    (cd "$WORK" && exec "$@" >"$WORK/$name.log" 2>&1) &
    PIDS+=($!)
}
#  a signed-in session for a DID, as the site keeps one (signin.ts)
session() { # did -> token
    local token
    token=hub_$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
    local hash
    hash=$(printf '%s' "$token" | sha256sum | cut -d' ' -f1)
    db "INSERT INTO web_session (token_hash, did, handle, created_at, expires_at) VALUES ('$hash', '$1', NULL, '2026-01-01T00:00:00Z', $(( ($(date +%s) + 3600) * 1000 )))"
    printf '%s' "$token"
}
get() { # session path -> "status\n" then body to $WORK/got
    curl -s -o "$WORK/got" -w '%{http_code}' ${1:+-H "Cookie: hub_session=$1"} "$SITE$2"
}

hub frps-config >"$WORK/frps.toml"
TOKEN=$(hub node add anasnode --owner $OWNER --local-port $NODE_PORT --out "$WORK/agent.toml" | sed -n 's/^Token (shown once): //p')
[ -n "$TOKEN" ] && ok "registered a node" || bad "registered a node"
BOARD=$(hub add coolbbs --sysop $OTHER --out "$WORK/agent-board.toml" | sed -n 's/^Token (shown once): //p')
sed -i "s|^transport.tls.useSystemCa = true|transport.tls.trustedCaFile = \"$WORK/tls.crt\"|" "$WORK/agent.toml"
has "its agent has one proxy, to /_node/" '^locations = \[ ?"/_node/" ?\]' "$(cat "$WORK/agent.toml")"
lacks "the edge's config serves nothing at /_node/" '_node' "$(hub caddyfile)"

#  the owner's folder: a picture, a note, a picture too big to fetch ahead,
#  something the hub can't open, and what's left out
mkdir -p "$WORK/art/sketches"
printf '\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89' >"$WORK/art/cat.png"
printf 'hello from my machine' >"$WORK/art/notes.txt"
cp "$WORK/art/cat.png" "$WORK/art/sketches/big.png"
head -c 300000 /dev/zero >>"$WORK/art/sketches/big.png"
printf 'x' >"$WORK/art/thing.bin"
printf 'secret' >"$WORK/art/.hidden"
cat > "$WORK/node.json" <<EOF
{ "name": "anasnode", "domain": "hub.test", "owner": "$OWNER", "port": $NODE_PORT,
  "folders": [ { "name": "art", "path": "$WORK/art" } ] }
EOF
CAT=$(sha256sum "$WORK/art/cat.png" | cut -d' ' -f1)
BIG=$(sha256sum "$WORK/art/sketches/big.png" | cut -d' ' -f1)

start node node "$NODE/src/main.ts" "$WORK/node.json"
start control node "$CONTROL/src/main.ts" "$WORK/hub.json"
sleep 2
start frps "$BIN/frps" -c "$WORK/frps.toml"
sleep 1
start agent "$BIN/frpc" -c "$WORK/agent.toml"
SECONDS=0
while [ $SECONDS -lt 20 ] && [ "$(db "SELECT COUNT(*) FROM tunnel_proxy WHERE name = 'anasnode'")" != 1 ]; do sleep 1; done
check "the node's tunnel is up" 1 "$(db "SELECT COUNT(*) FROM tunnel_proxy WHERE name = 'anasnode'")"
SECONDS=0
while [ $SECONDS -lt 45 ] && [ "$(db "SELECT COUNT(*) FROM node_file WHERE node = 'anasnode'")" = 0 ]; do sleep 1; done
check "the hub read its list" 4 "$(db "SELECT COUNT(*) FROM node_file WHERE node = 'anasnode'")"
check "and kept the small files it can open" 2 "$(db "SELECT COUNT(*) FROM node_cache WHERE node = 'anasnode'")"

echo "== on the hub's site"
MINE=$(session $OWNER)
THEIRS=$(session $OTHER)
check "its owner gets a picture" 200 "$(get "$MINE" "/node/files/$CAT")"
check "the same bytes" "$CAT" "$(sha256sum "$WORK/got" | cut -d' ' -f1)"
check "and a bigger one, fetched when opened" 200 "$(get "$MINE" "/node/files/$BIG")"
check "the same bytes" "$BIG" "$(sha256sum "$WORK/got" | cut -d' ' -f1)"
check "someone else gets nothing" 404 "$(get "$THEIRS" "/node/files/$CAT")"
check "nor does anyone signed out" 404 "$(get "" "/node/files/$CAT")"
check "the public /assets/ never has it" 404 "$(get "$MINE" "/assets/$CAT")"
get "$MINE" /node/files.json >/dev/null
LIST=$(cat "$WORK/got")
has "its owner's list names its files" '"path":"art/notes.txt"' "$LIST"
lacks "but not hidden ones" 'hidden' "$LIST"
has "and says what it can't open" '"path":"art/thing.bin".*"url":null' "$LIST"
get "$THEIRS" /node/files.json >/dev/null
check "someone else's list is empty" '{"nodes":[]}' "$(cat "$WORK/got")"

echo "== a node's token, trying a board's proxies"
attack() { # name reason toml-proxy-body
    cat >"$WORK/attack-$1.toml" <<EOF
serverAddr = "127.0.0.1"
serverPort = 17000
user = "anasnode"
metadatas.token = "$TOKEN"
loginFailExit = true
transport.tls.enable = true
transport.tls.trustedCaFile = "$WORK/tls.crt"
transport.tls.serverName = "hub.test"
log.to = "$WORK/attack-$1.log"

[[proxies]]
name = "p-$1"
localPort = $NODE_PORT
$3
EOF
    timeout 6 "$BIN/frpc" -c "$WORK/attack-$1.toml" >/dev/null 2>&1
    if grep -qiE "$2" "$WORK/attack-$1.log"; then ok "refused: $1"; else bad "refused: $1 ($(grep -E 'error|success' "$WORK/attack-$1.log" | tail -1 | cut -c25-140))"; fi
}
attack assets "nothing else" 'type = "http"
subdomain = "anasnode"
locations = ["/assets/"]'
attack ws "nothing else" 'type = "http"
subdomain = "anasnode"
locations = ["/ws"]'
attack board "not this node" 'type = "http"
subdomain = "coolbbs"
locations = ["/_node/"]'
attack mud "is not allowed" 'type = "tcpmux"
multiplexer = "httpconnect"
subdomain = "anasnode"
routeByHTTPUser = "awakemud"'
[ -n "$BOARD" ] && ok "(a board was there to steal from)" || bad "(a board was there to steal from)"

echo "== offline, and suspended"
for pid in "${PIDS[@]:0:1}"; do kill "$pid"; done
sleep 1
check "with the node off, what the hub kept still opens" 200 "$(get "$MINE" "/node/files/$CAT")"
hub suspend anasnode --reason "testing" >/dev/null
check "suspended, nothing opens" 404 "$(get "$MINE" "/node/files/$CAT")"
hub resume anasnode >/dev/null
hub remove anasnode >/dev/null
check "removed, its list is gone" 0 "$(db "SELECT COUNT(*) FROM node_file WHERE node = 'anasnode'")"

echo
echo "== $PASS passed, $FAIL failed"
[ $FAIL -eq 0 ] && rm -rf "$WORK" || echo "logs kept in $WORK"
[ $FAIL -eq 0 ]
