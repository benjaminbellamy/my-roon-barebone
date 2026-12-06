#!/bin/bash
#
# Rebuilds the Roon Server + HDMI kiosk + CEC remote setup described in
# README.md on a freshly installed Ubuntu Server.
#
# Usage: sudo ./install.sh <LAN_SUBNET>
#
# <LAN_SUBNET> is the local network allowed through the firewall, for example
# 192.168.1.0/24.
#
# The Roon installer started by this script asks for confirmation on the
# terminal, so the script cannot run unattended.

set -euo pipefail

ROON_INSTALLER_URL=https://download.roonlabs.net/builds/roonserver-installer-linuxx64.sh
CEC_EXTENSION_URL=https://github.com/benjaminbellamy/roon-cec-controller-extension.git
CEC_EXTENSION_DIR=/var/roon-cec-controller-extension
BACKUP_DEVICE=/dev/mmcblk0p1
BACKUP_MOUNTPOINT=/media/ROONBACK

if [ "$#" -ne 1 ]; then
    echo "Usage: sudo $0 <LAN_SUBNET>" >&2
    exit 1
fi
LAN_SUBNET=$1

if [ "$(id -u)" -ne 0 ]; then
    echo "This script must be run as root." >&2
    exit 1
fi

REPO_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

echo "== cloud-init"
# cloud-init sets up cloud machines at boot and has nothing to do on this one.
# The network configuration it wrote in /etc/netplan must stay: it is saved
# first and put back if the removal took it away.
cp -a /etc/netplan "$WORK_DIR/netplan"
apt-get purge -y 'cloud-init*'
cp -a --update=none "$WORK_DIR/netplan/." /etc/netplan/
# Not used here, and reported to block the boot once cloud-init is gone.
apt-get remove -y open-iscsi

echo "== Roon Server"
apt-get update
apt-get install -y curl ffmpeg cifs-utils bzip2
if [ ! -d /opt/RoonServer ]; then
    curl -fL -o "$WORK_DIR/roonserver-installer-linuxx64.sh" "$ROON_INSTALLER_URL"
    chmod +x "$WORK_DIR/roonserver-installer-linuxx64.sh"
    "$WORK_DIR/roonserver-installer-linuxx64.sh"
fi
# Roon Server runs as root: nobody else may write to its program folder.
chown -R root:root /opt/RoonServer
chmod -R go-w /opt/RoonServer

echo "== Backup SD card"
if [ -b "$BACKUP_DEVICE" ]; then
    mkdir -p "$BACKUP_MOUNTPOINT"
    if ! grep -q "$BACKUP_MOUNTPOINT" /etc/fstab; then
        cat "$REPO_DIR/files/etc/fstab.roonback" >> /etc/fstab
    fi
    if ! mountpoint -q "$BACKUP_MOUNTPOINT"; then
        mount "$BACKUP_MOUNTPOINT"
    fi
else
    echo "No SD card at $BACKUP_DEVICE, skipping."
fi

echo "== Kiosk"
if ! id roon >/dev/null 2>&1; then
    # The kiosk account only runs the X session: nobody logs into it.
    adduser --disabled-password --gecos Roon roon
fi
apt-get install -y --no-install-recommends xorg xserver-xorg-legacy openbox qutebrowser unclutter dbus-daemon fonts-lato
install -m 755 "$REPO_DIR/files/opt/roonkiosk.sh" /opt/roonkiosk.sh
install -m 644 "$REPO_DIR/files/etc/X11/Xwrapper.config" /etc/X11/Xwrapper.config
install -m 644 "$REPO_DIR/files/etc/systemd/system/roonkiosk.service" /etc/systemd/system/roonkiosk.service
install -d -o roon -g roon /home/roon/.config /home/roon/.config/qutebrowser /home/roon/.config/openbox
install -m 644 -o roon -g roon "$REPO_DIR/files/home/roon/.config/qutebrowser/config.py" \
    /home/roon/.config/qutebrowser/config.py
install -m 644 -o roon -g roon "$REPO_DIR/files/home/roon/.config/qutebrowser/roon-display.css" \
    /home/roon/.config/qutebrowser/roon-display.css
install -m 644 -o roon -g roon "$REPO_DIR/files/home/roon/.config/openbox/rc.xml" \
    /home/roon/.config/openbox/rc.xml
# Without this file qutebrowser opens its quickstart page at each start. An
# existing file is kept: qutebrowser stores its own state in it.
install -d -o roon -g roon /home/roon/.local /home/roon/.local/share /home/roon/.local/share/qutebrowser
if [ ! -e /home/roon/.local/share/qutebrowser/state ]; then
    install -m 644 -o roon -g roon "$REPO_DIR/files/home/roon/.local/share/qutebrowser/state" \
        /home/roon/.local/share/qutebrowser/state
fi

echo "== CEC extension"
apt-get install -y nodejs npm cec-utils git
if [ ! -d "$CEC_EXTENSION_DIR" ]; then
    git clone "$CEC_EXTENSION_URL" "$CEC_EXTENSION_DIR"
    # npm ci installs exactly the versions of the lock file.
    (cd "$CEC_EXTENSION_DIR" && npm ci --omit=dev)
fi
install -m 644 "$CEC_EXTENSION_DIR/roon-cec-controller-extension.service" \
    /etc/systemd/system/roon-cec-controller-extension.service

echo "== Display"
# The page with stories about what is playing (display/), which the kiosk
# shows. It is served on port 9420.
install -d /opt/roon-display
cp -r "$REPO_DIR/display/." /opt/roon-display/
(cd /opt/roon-display && npm ci --omit=dev)
install -m 644 /opt/roon-display/roon-display.service /etc/systemd/system/roon-display.service

echo "== Firewall"
apt-get install -y ufw
ufw default deny incoming
ufw default allow outgoing
# Roon uses many ports, some of them random: the whole local network is allowed.
ufw allow from "$LAN_SUBNET"
ufw allow from fe80::/10
# Roon ARC, reached from outside the local network.
ufw allow 55002/tcp
ufw --force enable

echo "== Services"
systemctl daemon-reload
systemctl enable --now roonkiosk.service roon-cec-controller-extension.service roon-display.service

echo "Done. Finish the setup from a Roon remote: see \"Roon settings\" in README.md."
