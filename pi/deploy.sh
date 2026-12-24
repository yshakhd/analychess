#!/bin/sh
# Copy the app to the Pi and (re)start it. Safe to run again.
set -e
cd "$(dirname "$0")/.."
# the Pi's name, from the environment or a PI= line in .env
PI=${PI:-$(sed -n 's/^PI=//p' .env 2>/dev/null)}
: "${PI:?Set PI to the name of your Raspberry Pi}"
DIR=/opt/stacks/postmortem
ssh "$PI" "mkdir -p $DIR/app $DIR/data"
rsync -a pi/compose.yaml "$PI:$DIR/"
rsync -a --delete server.mjs store.mjs package.json public "$PI:$DIR/app/"
ssh "$PI" "cd $DIR && docker compose up -d && docker compose restart"
# Publishing to the tailnet needs sudo, once; it survives restarts
ssh "$PI" 'tailscale serve status | grep -q :4180 || echo "Run once on the Pi: sudo tailscale serve --bg --https=4180 http://127.0.0.1:4180"'
