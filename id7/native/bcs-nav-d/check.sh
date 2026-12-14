#!/bin/sh
# Install check: the service and the guide run, the app's socket is there.
systemctl is-active --quiet bcs-nav-d.service || { echo "bcs-nav-d not active"; exit 1; }
systemctl is-active --quiet bcs-nav-guide.service || { echo "bcs-nav-guide not active"; exit 1; }
i=0; while [ ! -S /run/bcs-nav-d/ctl.sock ] && [ $i -lt 10 ]; do sleep 1; i=$((i+1)); done
[ -S /run/bcs-nav-d/ctl.sock ] || { echo "no /run/bcs-nav-d/ctl.sock"; exit 1; }
echo ok
