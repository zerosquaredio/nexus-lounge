#!/bin/sh
#  The hub admin command line, run as the hub user with the server config
#  and secrets: hubctl list, hubctl add ..., hubctl help. Installed on the
#  hub's server as /usr/local/bin/hubctl (docs/admin/running_a_hub.md).
#
#  Which admin ran it (their own login, as sudo says) is passed on for the
#  moderation log: running as the hub user, the command can't tell otherwise.
cd /srv/hub || exit 1
admin=$(printf '%s' "${SUDO_USER:-$(id -un)}" | tr -cd 'A-Za-z0-9._-')
exec sudo -u hub sh -c "export HUB_ADMIN='$admin'; set -a; [ -r /etc/hub/secrets.env ] && . /etc/hub/secrets.env; set +a; exec /opt/node/bin/node /srv/hub/control/src/cli.ts --config /srv/hub/hub.json \"\$@\"" hubctl "$@"
