#!/usr/bin/env bash
#  AwakeMUD CE beside a board, on the board's server. Run as root (sudo).
#
#    mud.sh build          Fetch the pinned commit and build awakemud:<commit>
#    mud.sh start          Start the database and the MUD, and connect the
#                          board's container to their network. A MUD running
#                          an older build of the image is replaced.
#    mud.sh stop          Stop both, and the relay (the board's container
#                          stays connected)
#    mud.sh status         Containers, memory, and the network's members
#    mud.sh check          From the board's container, check the MUD answers;
#                          check the MUD can't reach the internet; check the
#                          relay answers
#    mud.sh relay          Start the relay for MUD clients (start does too)
#    mud.sh backup         Dump the database and the lib/ volume to backups/
#    mud.sh staff NAME     Make the character NAME staff (rank 10). Its
#                          player must be logged out first.
#
#  Settings (environment), with the trial's values:
#    MUD_HOME     /srv/test2mud: secrets.env, src/ (the source), backups/
#    MUD_BOARD    test2bbs, the board's container
#    MUD_PREFIX   test2mud: the network, containers and volumes are named
#                 from it (test2mud, test2mud-db, test2mud-mud, ...)
#    MUD_RELAY_PORT  18820: where the relay for MUD clients listens, on
#                 127.0.0.1 only; "" for no relay
#
#  $MUD_HOME/settings.env (optional, not secret) can set STAFF_EMAIL, the
#  contact address the game shows, in place of its placeholder. It is
#  compiled in, so changing it means build, then start.
#
#  The MUD and its database have no published ports, and their network is
#  internal: no way out to the internet. Only the board's container joins it,
#  and reaches the MUD at awakemud:4000.
#
#  MUD clients come through the hub's gate (build_mud_clients.md): the
#  board's tunnel agent, on this machine, reaches the MUD through a relay
#  (socat, $MUD_PREFIX-relay) that joins the MUD's network and listens on
#  127.0.0.1:$MUD_RELAY_PORT. The relay is on a network of its own too, to
#  publish its port; the MUD and database still have no way out.

set -euo pipefail

COMMIT=26aad8df71226413d0015713dc028ee114d5bc5c
REPO_URL=https://github.com/luciensadi/AwakeMUD.git
MYSQL_IMAGE=mysql:8.4@sha256:dda33f32f0a2dce4cdbf3ffc3ea4db2a99d8f3fa4f22ad41986995f5b9fa46e5

HERE=$(cd "$(dirname "$0")" && pwd)
MUD_HOME=${MUD_HOME:-/srv/test2mud}
MUD_BOARD=${MUD_BOARD:-test2bbs}
MUD_PREFIX=${MUD_PREFIX:-test2mud}
NET=$MUD_PREFIX
DB=$MUD_PREFIX-db
MUD=$MUD_PREFIX-mud
RELAY=$MUD_PREFIX-relay
RELAY_NET=$MUD_PREFIX-relay
RELAY_PORT=${MUD_RELAY_PORT-18820}
RELAY_IMAGE=mudrelay:1
IMAGE=awakemud:${COMMIT:0:7}
SECRETS=$MUD_HOME/secrets.env
SETTINGS=$MUD_HOME/settings.env

die() {
    echo "mud: $*" >&2
    exit 1
}

[ "$(id -u)" = 0 ] || die 'run as root (sudo)'

#  The database's passwords, made once and kept in secrets.env (root only)
secrets() {
    install -d -m 755 "$MUD_HOME"
    if [ ! -f "$SECRETS" ]; then
        (
            umask 077
            {
                echo "MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)"
                echo "MYSQL_DATABASE=AwakeMUD"
                echo "MYSQL_USER=AwakeMUD"
                echo "MYSQL_PASSWORD=$(openssl rand -hex 24)"
            } >"$SECRETS"
        )
        echo "Made $SECRETS."
    fi
    chmod 600 "$SECRETS"
}

build() {
    secrets
    command -v git >/dev/null || die 'git is needed to fetch the source'
    if [ ! -d "$MUD_HOME/src/.git" ]; then
        git clone -q "$REPO_URL" "$MUD_HOME/src"
    fi
    git -C "$MUD_HOME/src" cat-file -e "$COMMIT^{commit}" 2>/dev/null ||
        git -C "$MUD_HOME/src" fetch -q origin
    git -C "$MUD_HOME/src" -c advice.detachedHead=false checkout -q "$COMMIT"
    #  a clean export of the commit, as the build context
    local ctx pwfile
    ctx=$(mktemp -d)
    pwfile=$(mktemp)
    trap 'rm -rf "$ctx" "$pwfile"' RETURN
    git -C "$MUD_HOME/src" archive "$COMMIT" | tar -C "$ctx" -xf -
    grep '^MYSQL_PASSWORD=' "$SECRETS" | cut -d= -f2- | tr -d '\n' >"$pwfile"
    local email=
    if [ -f "$SETTINGS" ]; then
        email=$(grep '^STAFF_EMAIL=' "$SETTINGS" | cut -d= -f2- | tr -d '\r\n' || true)
    fi
    if [ -n "$email" ] && ! [[ "$email" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
        die "STAFF_EMAIL in $SETTINGS isn't an address"
    fi
    echo "Building $IMAGE (this takes a while)..."
    docker buildx build --load --progress=plain \
        --secret id=mysql_password,src="$pwfile" \
        --build-arg STAFF_EMAIL="$email" \
        -t "$IMAGE" -f "$HERE/Dockerfile" "$ctx" >"$MUD_HOME/build-${COMMIT:0:7}.log" 2>&1 ||
        { tail -40 "$MUD_HOME/build-${COMMIT:0:7}.log" >&2; die "the build failed; log in $MUD_HOME/build-${COMMIT:0:7}.log"; }
    echo "Built $IMAGE (log in $MUD_HOME/build-${COMMIT:0:7}.log)."
}

running() {
    [ "$(docker container inspect -f '{{.State.Running}}' "$1" 2>/dev/null)" = true ]
}

start() {
    [ -f "$SECRETS" ] || die "no $SECRETS; run build first"
    docker image inspect "$IMAGE" >/dev/null 2>&1 || die "no image $IMAGE; run build first"
    docker network inspect "$NET" >/dev/null 2>&1 ||
        docker network create --internal "$NET" >/dev/null

    if ! running "$DB"; then
        docker rm "$DB" >/dev/null 2>&1 || true
        #  The first start loads AwakeMUD's schema, with the project's own
        #  script, from the source's SQL/.
        docker run -d --name "$DB" --network "$NET" --restart unless-stopped \
            --env-file "$SECRETS" \
            -v "$MUD_PREFIX-db:/var/lib/mysql" \
            -v "$MUD_HOME/src/SQL:/docker-entrypoint-initdb.d/sql-source:ro" \
            -v "$MUD_HOME/src/docker/db/init-db.sh:/docker-entrypoint-initdb.d/00-init-db.sh:ro" \
            --user 999:999 --cap-drop ALL --security-opt no-new-privileges \
            --memory 384m --memory-swap 384m --pids-limit 200 \
            --read-only --tmpfs /tmp --tmpfs /var/run/mysqld:uid=999,gid=999 \
            --health-cmd 'mysqladmin ping -h 127.0.0.1 --silent' \
            --health-interval 5s --health-retries 60 \
            "$MYSQL_IMAGE" \
            --innodb-buffer-pool-size=64M --performance-schema=OFF \
            --skip-name-resolve --max-connections=30 >/dev/null
    fi
    echo -n "Waiting for the database"
    for _ in $(seq 1 120); do
        [ "$(docker container inspect -f '{{.State.Health.Status}}' "$DB")" = healthy ] && break
        running "$DB" || { echo; docker logs --tail 30 "$DB" >&2; die 'the database stopped'; }
        echo -n .
        sleep 2
    done
    echo
    [ "$(docker container inspect -f '{{.State.Health.Status}}' "$DB")" = healthy ] ||
        { docker logs --tail 30 "$DB" >&2; die 'the database did not come up'; }

    #  a MUD on an older build of the image is replaced
    if running "$MUD" && [ "$(docker container inspect -f '{{.Image}}' "$MUD")" != \
        "$(docker image inspect -f '{{.Id}}' "$IMAGE")" ]; then
        echo "Replacing $MUD with the new build of $IMAGE."
        docker stop -t 30 "$MUD" >/dev/null
    fi
    if ! running "$MUD"; then
        docker rm "$MUD" >/dev/null 2>&1 || true
        docker run -d --name "$MUD" --network "$NET" --network-alias awakemud \
            --restart unless-stopped \
            -v "$MUD_PREFIX-lib:/app/lib" \
            --cap-drop ALL --security-opt no-new-privileges \
            --memory 512m --memory-swap 512m --pids-limit 100 \
            --read-only --tmpfs /tmp \
            "$IMAGE" >/dev/null
    fi

    if ! docker container inspect -f '{{json .NetworkSettings.Networks}}' "$MUD_BOARD" |
        grep -q "\"$NET\""; then
        docker network connect "$NET" "$MUD_BOARD"
        echo "Connected $MUD_BOARD to $NET."
    fi
    echo "Started $DB and $MUD ($IMAGE)."
    relay
}

#  The relay for MUD clients, if MUD_RELAY_PORT names a port
relay() {
    [ -n "$RELAY_PORT" ] || return 0
    [[ "$RELAY_PORT" =~ ^[0-9]{2,5}$ ]] || die "MUD_RELAY_PORT isn't a port"
    if ! docker image inspect "$RELAY_IMAGE" >/dev/null 2>&1; then
        echo "Building $RELAY_IMAGE..."
        docker buildx build --load -q -t "$RELAY_IMAGE" -f "$HERE/Dockerfile.relay" "$HERE" >/dev/null
    fi
    docker network inspect "$RELAY_NET" >/dev/null 2>&1 ||
        docker network create "$RELAY_NET" >/dev/null
    if ! running "$RELAY"; then
        docker rm "$RELAY" >/dev/null 2>&1 || true
        #  on its own network first, to publish its port (127.0.0.1 only);
        #  then on the MUD's, where it finds awakemud
        docker run -d --name "$RELAY" --network "$RELAY_NET" --restart unless-stopped             -p "127.0.0.1:$RELAY_PORT:4000"             --cap-drop ALL --security-opt no-new-privileges             --memory 64m --memory-swap 64m --pids-limit 300 --read-only             "$RELAY_IMAGE" TCP-LISTEN:4000,fork,reuseaddr,max-children=200 TCP:awakemud:4000 >/dev/null
        docker network connect "$NET" "$RELAY"
    fi
    echo "Relay for MUD clients on 127.0.0.1:$RELAY_PORT."
}

stop() {
    docker stop -t 5 "$RELAY" >/dev/null 2>&1 || true
    docker stop -t 30 "$MUD" "$DB" >/dev/null 2>&1 || true
    echo "Stopped $MUD, $DB and the relay."
}

status() {
    docker ps -a --filter "name=^$MUD_PREFIX-" --format '{{.Names}}  {{.Image}}  {{.Status}}'
    docker stats --no-stream --format '{{.Name}}  {{.MemUsage}}  {{.CPUPerc}}' "$DB" "$MUD" 2>/dev/null || true
    echo "On $NET: $(docker network inspect -f '{{range .Containers}}{{.Name}} {{end}}' "$NET" 2>/dev/null)"
}

check() {
    echo -n "From $MUD_BOARD, awakemud:4000: "
    if docker exec "$MUD_BOARD" node -e '
        const s = require("net").connect(4000, "awakemud");
        let got = "";
        s.setTimeout(8000, () => { console.log("no answer"); process.exit(1); });
        s.on("data", d => { got += d; if (got.length > 200) { console.log("answers"); process.exit(0); } });
        s.on("error", e => { console.log(e.message); process.exit(1); });'; then :; else die 'the board cannot reach the MUD'; fi
    echo -n "From $MUD, the internet: "
    if docker exec "$MUD" bash -c 'exec 3<>/dev/tcp/1.1.1.1/443' 2>/dev/null; then
        die 'the MUD can reach the internet; its network should be internal'
    fi
    echo 'unreachable, as it should be'
    echo -n 'Published ports: '
    docker container inspect -f '{{len .HostConfig.PortBindings}}' "$DB" "$MUD" | tr '\n' ' '
    echo '(both should be 0)'
    if [ -n "$RELAY_PORT" ]; then
        echo -n "The relay, 127.0.0.1:$RELAY_PORT: "
        if timeout 8 bash -c "exec 3<>/dev/tcp/127.0.0.1/$RELAY_PORT; head -c 200 <&3 >/dev/null"; then
            echo 'answers'
        else
            die "the relay doesn't reach the MUD"
        fi
        echo -n 'Published: '
        docker container inspect -f '{{json .HostConfig.PortBindings}}' "$RELAY"
    fi
}

backup() {
    install -d -m 700 "$MUD_HOME/backups"
    local at
    at=$(date -u +%Y%m%d-%H%M%S)
    docker exec "$DB" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -uroot --single-transaction "$MYSQL_DATABASE"' |
        gzip >"$MUD_HOME/backups/db-$at.sql.gz"
    docker run --rm --network none -v "$MUD_PREFIX-lib:/data:ro" --entrypoint tar "$IMAGE" -C /data -czf - . \
        >"$MUD_HOME/backups/lib-$at.tar.gz"
    echo "Backed up to $MUD_HOME/backups/{db,lib}-$at.*"
}

staff() {
    local name=${1:-}
    [[ "$name" =~ ^[A-Za-z]{2,20}$ ]] || die 'usage: staff NAME (letters only)'
    #  Rank is a reserved word in MySQL 8, hence the backquotes
    docker exec -i "$DB" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot "$MYSQL_DATABASE"' <<SQL
UPDATE pfiles SET \`Rank\` = 10 WHERE Name = '$name';
SELECT idnum, Name, \`Rank\` FROM pfiles WHERE Name = '$name';
SQL
}

case "${1:-}" in
    build) build ;;
    start) start ;;
    stop) stop ;;
    status) status ;;
    relay) relay ;;
    check) check ;;
    backup) backup ;;
    staff) staff "${2:-}" ;;
    *) sed -n '2,/^$/s/^# \{0,2\}//p' "$0" >&2; exit 1 ;;
esac
