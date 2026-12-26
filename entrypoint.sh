#!/bin/sh
set -eu

mkdir -p /run/sshd
ssh-keygen -A >/dev/null 2>&1
/usr/sbin/sshd

exec env HOME=/home/node HOSTNAME=0.0.0.0 setpriv --reuid=node --regid=node --clear-groups -- node server.js
