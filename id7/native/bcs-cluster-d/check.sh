#!/bin/sh
# Install check: the service and the guide run, the app's socket is there.
systemctl is-active --quiet bcs-cluster-d.service || { echo "bcs-cluster-d not active"; exit 1; }
systemctl is-active --quiet bcs-cluster-guide.service || { echo "bcs-cluster-guide not active"; exit 1; }
i=0; while [ ! -S /run/bcs-cluster-d/ctl.sock ] && [ $i -lt 10 ]; do sleep 1; i=$((i+1)); done
[ -S /run/bcs-cluster-d/ctl.sock ] || { echo "no /run/bcs-cluster-d/ctl.sock"; exit 1; }
echo ok
