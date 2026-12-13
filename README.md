# My Roon barebone

A small Intel NUC that is a complete Roon system for a living room: music server, multichannel
HDMI player, "now playing" screen on the TV, and controlled with the amplifier remote control.
Roon Server plays through the HDMI output itself: no separate Roon Bridge is needed.

![The NUC, with a Roon logo on its lid](images/rooncore-nuc.jpg)

## TL;DR

- **What it is.** One Intel NUC running Ubuntu Server, plugged into a 5.1 AV amplifier with
  one HDMI cable.
- **What it does.** It runs Roon Server and plays music itself, in stereo or 5.1. It shows
  what is playing on the TV, with stories and pictures about the music and sound meters:
  see [The display](#the-display). Play, pause, next and previous work from the amplifier
  remote control, and the amplifier volume can be set from the Roon app, through HDMI-CEC or
  the network and the
  [Roon CEC Controller Extension](https://github.com/benjaminbellamy/roon-cec-controller-extension).
- **What is here.** The configuration files of the machine, an install script, and the steps
  to rebuild it.
- **How to rebuild it.** Install Ubuntu Server LTS, run `sudo ./install.sh <LAN_SUBNET>`, then
  finish in the Roon app. See [Rebuild](#rebuild).
- **How it has held up.** Installed on 30 November 2018. As of December 2026 it has been
  running flawlessly for 8 years, upgraded in place from one Ubuntu LTS release to the next.
- **Hardware needed.** An Intel Core i3 is plenty for usual Roon use.

![Roon's own display page on the TV](images/tv-display.jpg)

*Roon's own display page, which the TV showed until December 2026; it now shows
[the display](#the-display) of this repository. Photo:
[Kimiko Ishizaka studying a musical score](https://commons.wikimedia.org/wiki/File:Kimiko_Ishizaka_studying_a_musical_score.jpg)
by RobertDouglass, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), cropped and
placed in the screenshot. Cover: Open Goldberg Variations, Kimiko Ishizaka, CC0. This picture
is under CC BY-SA 4.0.*

The setup was first described in November 2018 on the Roon community forum:
[My Perfect Roon Core/Bridge](https://community.roonlabs.com/t/my-perfect-roon-core-bridge/54371).

## Why a Roon Server?

[Roon](https://roon.app/) is a music player built around metadata. It gathers your own
files and streaming services in one library, and plays them on audio devices all around the
house.

- **It adds information that is not stored in the audio files:** credits, biographies,
  reviews, lyrics, links between artists and works.
- **It tidies the library:** it detects duplicates and alternate versions of an album, and
  groups the discs of a set.
- **It adapts the audio to each output:** PCM or DSD, high resolution, stereo or
  multichannel. Each device receives what it can play, converted when needed.

![What Roon does: adds metadata, tidies the library, adapts the audio to each output](images/roon.svg)

Roon is split in three parts:

- **Roon Server** (formerly called Roon Core) holds the library, reads the files, does the
  audio processing and sends the music to the outputs.
- **Outputs** play the music: network players, USB DACs, or a computer running Roon Bridge.
- **Remotes** are the apps on phones, tablets and computers. They only show the library and
  send commands.

So Roon needs one machine that runs Roon Server and stays on. It can be the desktop computer
you already have, but then music stops when that computer sleeps or is turned off. A small
dedicated server solves that:

- the library is always available, to every room and every remote,
- it sits next to the network storage, on a cable,
- it makes no noise and uses little power,
- listening away from home (Roon ARC) works at any time.

Roon sells such a machine (Nucleus) and gives away a system to turn an Intel NUC into one
(ROCK). This repository is a third way: a normal Linux installation, which can do more than
serve music.

## Why not ROCK?

- **No SSH access.** ROCK is a closed appliance.
- **Nothing on its video output.** This machine is also the player plugged into the amplifier,
  so its HDMI output should show something worth looking at.
- **No extra software.** The remote control needs a small program next to Roon Server.

## How it fits together

![How the devices are connected](images/overview.svg)

- **One HDMI cable** carries the audio (stereo or 5.1) and the video to the amplifier, which
  passes the video on to the TV.
- **The same cable carries HDMI-CEC** both ways: the keys pressed on the amplifier remote
  control come back to the NUC, and the NUC sets the amplifier volume. With a Yamaha
  MusicCast amplifier, the volume can go over the network instead.
- **The NUC has no CEC of its own.** An internal HDMI-CEC adapter adds it.

![What runs on the NUC](images/software.svg)

The drawing is older than the display: the kiosk browser now shows the page of
`roon-display.service`, on port 9420.

Four systemd services start at boot:

| Service | Unit file comes from | Role |
|---|---|---|
| `roonserver.service` | written by the Roon installer | Roon Server, which also plays through the HDMI output |
| `roonkiosk.service` | [`files/etc/systemd/system/roonkiosk.service`](files/etc/systemd/system/roonkiosk.service) | X session with a fullscreen browser on the display's page |
| `roon-display.service` | [`display/roon-display.service`](display/roon-display.service) | The page shown on the TV, and its settings page |
| `roon-cec-controller-extension.service` | [roon-cec-controller-extension](https://github.com/benjaminbellamy/roon-cec-controller-extension) | Remote control through HDMI-CEC, amplifier volume through HDMI-CEC or the network |

## The display

Roon's own display page shows a cover, a title, the artists, a progress bar and an artist
photo, and nothing can be added to it. The TV shows instead a page served by a small Node.js
service, in [`display/`](display/), which is a Roon extension named *Roon Display*.

**What is on the screen**

- **The cover, the title, the artists and the album**, as Roon gives them. A long title is
  written smaller rather than cut.
- **Stories and pictures about the music**, looked up when a track starts. The unexpected is
  preferred to the data sheet: how a song was recorded rather than its release date. Each
  text and picture is shown with its source, and pictures with their author and licence.
- **The queue**: the songs of the album, or the playlist being played.
- **A sound meter**: a spectrum as bars, a globe of light in the colours of the cover that
  swells and turns with the beat, a VU meter with bars or a VU meter with needles. The VU
  meters have one bar or one dial for each channel, up to eight, under the name of its
  loudspeaker. The lamp of a dial lights when its needle goes past +2.
  Where five or eight dials leave an empty place, the name of the display is written.
  During a pause and between two tracks the meter stays in its tile, at rest.
- **Roon's own display page**, when asked for: in a tile, in the place of all the tiles, or
  with only the queue next to it.
- **A bottom row**: what the zone does (playing, paused, loading), the position in the track, where the music comes from (the library or
  Qobuz), the format of the file (codec, bits, sample
  rate, channels), then the sound mode of the amplifier, its loudspeakers, the volume and mute.
  A wireless rear loudspeaker that is not linked to the amplifier is a red cross; a loudspeaker
  that the music leaves silent (the centre and the rear ones for stereo played as recorded) is dim.
- **Colours** taken from the cover.

The screen is a grid of eight squares over the bottom row; each of these is a tile of one or
several squares. Tiles are placed once at the start of a track, and nothing moves more often
than every 30 seconds.

**Where the stories come from**

| Source | What it brings | Account |
|---|---|---|
| [MusicBrainz](https://musicbrainz.org/) | Identifies the recording, and links to the other sources | No |
| [Wikidata](https://www.wikidata.org/), [Wikipedia](https://www.wikipedia.org/), [Wikimedia Commons](https://commons.wikimedia.org/) | Facts, stories, free pictures | No |
| [Discogs](https://www.discogs.com/) | Who plays on the track, studios and sleeve notes | Yes |
| [Genius](https://genius.com/) | Explanations of the lyrics, samples | Yes |
| [setlist.fm](https://www.setlist.fm/) | Latest concerts with the song | Yes |
| [AcoustID](https://acoustid.org/) | Identifies a file by its sound | Yes |

A source without its key is skipped. When nothing is sure about a track, nothing is shown
about it: no story rather than a wrong one.

**How it knows more than Roon tells**

Roon's API gives three lines of text, a cover, the position and the volume. The service runs
on the same machine as Roon Server, and uses that:

- **The file being played** is named in Roon's log
  (`/var/roon/RoonServer/Logs/RoonServer_log.txt`). Its tags may hold MusicBrainz identifiers
  or an ISRC, which identify the recording without guessing from names. The log is not an
  interface: without it the display still works, only less precisely.
- **The sound meters** come from that file, decoded a second time with `ffmpeg` from the
  position Roon reports. The sound that goes to the amplifier is not touched.
- **A streamed track has no file**: it is looked up by its names, and has no sound meter.

**Settings**

- **In Roon**, *Settings > Extensions > Roon Display*: the zone to show.
- **On the settings page**, `http://<NUC>:9420/settings`, from any device of the local network:
  the sources and the keys of their accounts (with a link to the page where each key is
  created), how much the screen is dimmed (all of it but the bottom row), the sound meter, Roon's own page (none, one tile, all tiles, or with the queue), the reading speed, the time a picture
  stays, the minimal delay between two changes of the screen, the delays of the screen saver,
  and the address of a Yamaha
  MusicCast amplifier. The page has no password. A phone can install it as an application;
  it does not work offline.
- **With a MusicCast amplifier**, its sound mode is shown in the bottom row, and it is set to
  *Straight* when a track with more than two channels starts in another mode, *Direct*
  excepted.
- **The settings and the keys** are kept on the machine, in
  `/var/lib/roon-display/config.json`, never in this repository.

The tests run with `node --test` in `display/`.

## Hardware

| Part | Model |
|---|---|
| Computer | Intel NUC7i3BNK (Core i3-7100U, 2 cores / 4 threads), BIOS BNKBL357.86A.0092 (2023-05-22) |
| Memory | 2 x G.Skill RipJaws SO-DIMM 8 GB DDR4-2133 CL15 (F4-2133C15-8GRS), 16 GB in total |
| System disk | Corsair Force MP300 120 GB NVMe |
| CEC | Pulse-Eight Intel NUC HDMI-CEC Adapter (internal, USB `2548:1002`, appears as `/dev/ttyACM0`) |
| Backup media | 32 GB micro SD card in the NUC card reader, FAT32, label `ROONBACK` |
| Amplifier | 5.1 AV amplifier with HDMI and HDMI-CEC |
| Music storage | NAS on the local network, shared with SMB |
| Network | Wired gigabit Ethernet (the NUC Wi-Fi is not used) |

- **An Intel Core i3 is plenty for usual Roon use.** With a library of about 30,000 tracks,
  this one is idle 98 % of the time. Only heavy signal processing, such as upsampling to DSD,
  would call for more.
- **The SD card holds Roon's scheduled backups.** If the disk fails, or to reinstall, the
  database comes back from the card, and the card comes out of the NUC with one finger.
- **Update the NUC firmware** before installing anything.

### The logo on the lid

I made the Roon logo on the lid with a Silhouette Portrait, a small cutting machine. The
outline was drawn in Silhouette Studio, 49.8 mm wide and 14.3 mm high.

![The logo outline in Silhouette Studio](images/roon-logo-silhouette.jpg)

## Software

Versions seen on the running server on 2026-12-05:

| Component | Version | Source |
|---|---|---|
| Ubuntu Server | 26.04.1 LTS, kernel 7.0.0-44-generic | Installed as 18.10 on 2018-11-30, upgraded in place to LTS releases since |
| Roon Server | 2.75 (build 1727) production | Roon installer, then self-updating |
| qutebrowser | 3.7.0 | Ubuntu package |
| openbox | 3.6.1 | Ubuntu package |
| X.Org (`xorg`, `xserver-xorg-legacy`) | 7.7 / 21.1.22 | Ubuntu packages |
| unclutter | 8 | Ubuntu package |
| fonts-lato | 2.015 | Ubuntu package |
| roon-display | 0.1.0 | [`display/`](display/) of this repository |
| Node.js | 22.22.1 | Ubuntu package |
| cec-utils / libcec | 7.1.1 | Ubuntu package |
| ffmpeg | 8.0.1 | Ubuntu package |
| cifs-utils | 7.4 | Ubuntu package |
| [roon-cec-controller-extension](https://github.com/benjaminbellamy/roon-cec-controller-extension) | 0.3.0 | git clone |
| npm | 9.2.0 | Ubuntu package |
| ufw | enabled | Ubuntu package |

## Files in this repository

| File | Installed as |
|---|---|
| [`install.sh`](install.sh) | Not installed: run once to rebuild the machine |
| [`files/opt/roonkiosk.sh`](files/opt/roonkiosk.sh) | `/opt/roonkiosk.sh` |
| [`files/etc/systemd/system/roonkiosk.service`](files/etc/systemd/system/roonkiosk.service) | `/etc/systemd/system/roonkiosk.service` |
| [`files/etc/X11/Xwrapper.config`](files/etc/X11/Xwrapper.config) | `/etc/X11/Xwrapper.config` |
| [`files/home/roon/.config/qutebrowser/config.py`](files/home/roon/.config/qutebrowser/config.py) | `/home/roon/.config/qutebrowser/config.py` |
| [`files/home/roon/.config/qutebrowser/roon-display.css`](files/home/roon/.config/qutebrowser/roon-display.css) | `/home/roon/.config/qutebrowser/roon-display.css` |
| [`files/home/roon/.config/openbox/rc.xml`](files/home/roon/.config/openbox/rc.xml) | `/home/roon/.config/openbox/rc.xml` |
| [`files/home/roon/.local/share/qutebrowser/state`](files/home/roon/.local/share/qutebrowser/state) | `/home/roon/.local/share/qutebrowser/state`, if absent |
| [`files/etc/fstab.roonback`](files/etc/fstab.roonback) | One line appended to `/etc/fstab` |
| [`display/`](display/) | `/opt/roon-display` |
| [`display/roon-display.service`](display/roon-display.service) | `/etc/systemd/system/roon-display.service` |

The files under `files/` are the ones installed on the server.

## Rebuild

### 1. Ubuntu Server

Install Ubuntu Server on the NVMe disk, in English, with:

- an **LTS release**. This is highly recommended: an LTS release is supported for five years,
  while the releases in between are only supported for nine months, so you have to upgrade
  every six months. This machine started on 18.10 and has since been upgraded in place to
  almost every LTS release, up to 26.04,
- host name `rooncore`,
- the OpenSSH server enabled,
- wired Ethernet with DHCP.

Then update it:

```
sudo apt update
sudo apt upgrade
```

Use the server edition, not the desktop edition: the desktop audio stack got in the way of
Roon's audio output.

### 2. Run the install script

```
git clone https://github.com/benjaminbellamy/my-roon-barebone.git
cd my-roon-barebone
sudo ./install.sh <LAN_SUBNET>
```

`<LAN_SUBNET>` is the local network allowed through the firewall, for example `192.168.1.0/24`.

**The script has not been run on a real machine yet.** It was written from the state of the
running server and only checked for syntax. Read it before running it.

What it does, in order:

1. Removes `cloud-init` and `open-iscsi`, which have no use on this machine, and keeps the
   network configuration in `/etc/netplan`. Then installs `curl`, `ffmpeg`, `cifs-utils` and
   `bzip2`, downloads the
   [Roon Server installer](https://help.roonlabs.com/portal/en/kb/articles/linux-install) and runs
   it. The installer asks for confirmation, puts the program in `/opt/RoonServer`, the data in
   `/var/roon`, and creates `roonserver.service`. The script then gives `/opt/RoonServer` to
   root and removes write access for everybody else.
2. If an SD card is present at `/dev/mmcblk0p1`, mounts it on `/media/ROONBACK` and adds it to
   `/etc/fstab`.
3. Creates the unprivileged `roon` user, installs `xorg`, `xserver-xorg-legacy`, `openbox`,
   `qutebrowser`, `unclutter`, `dbus-daemon` and `fonts-lato` (without recommended packages), then the
   kiosk script, the qutebrowser and openbox configurations, `Xwrapper.config` (lets a
   non-console user start X) and `roonkiosk.service`. It also creates the qutebrowser
   `state` file that stops the browser from opening its quickstart page.
4. Installs `nodejs`, `npm`, `cec-utils` and `git`, clones the
   [CEC extension](https://github.com/benjaminbellamy/roon-cec-controller-extension) into
   `/var/roon-cec-controller-extension`, runs `npm ci` and installs its service. The service
   runs as a dynamic user in the `dialout` group, which owns `/dev/ttyACM0`. It keeps its
   Roon pairing token and its settings in `/var/lib/roon-cec-controller-extension`.
5. Copies [`display/`](display/) to `/opt/roon-display`, runs `npm ci` there and installs
   `roon-display.service`. The service runs as a dynamic user and keeps its Roon pairing
   token and its settings in `/var/lib/roon-display`.
6. Enables the `ufw` firewall: everything is allowed from `<LAN_SUBNET>` and from IPv6
   link-local addresses, port 55002 (Roon ARC) is open to all, the rest is refused.
7. Enables and starts `roonkiosk.service`, `roon-cec-controller-extension.service` and
   `roon-display.service`.

### 3. SSH

The script does not touch SSH. Once a key is installed in `~/.ssh/authorized_keys`, refuse
passwords:

```
printf 'PasswordAuthentication no\nX11Forwarding no\n' | sudo tee /etc/ssh/sshd_config.d/10-keys-only.conf
sudo sshd -t && sudo systemctl reload ssh
```

### 4. Roon settings

From a Roon remote (phone, tablet or computer):

1. Log in, or restore a backup from `/media/ROONBACK/RoonBackups` (*Settings > Backups*).
2. *Settings > Storage*: add the NAS shares as network shares
   (`smb://<NAS_HOST>/<SHARE>`, with the NAS user name and password). Roon mounts them itself
   under `/mnt/RoonStorage_*`. Nothing goes in `/etc/fstab` for them.
3. *Settings > Backups*: schedule backups to `/media/ROONBACK/RoonBackups`. The running
   server writes one every 4 days at 02:00 UTC. It also has a second scheduled backup, to
   `/var/RoonBackups` on the system disk, at 01:00 UTC.
4. *Settings > Audio*: enable the HDMI output of the NUC and set it up as a 5.1 device.
5. *Settings > Extensions*: enable *Roon Display*, open its settings and choose the zone to
   show (the amplifier zone). The other settings are on its own page,
   `http://<NUC>:9420/settings`: see [The display](#the-display).
6. Only when Roon's own page is shown: choose the display for the amplifier zone.
   The kiosk browser appears in Roon as a display once it has loaded that page.
7. *Settings > Extensions*: enable *Roon CEC Controller*, open its settings and choose the
   zone to control (the amplifier zone) and the seek amount (5 seconds here).
8. To set the amplifier volume from the Roon app, choose *HDMI-CEC amplifier*, or
   *MusicCast amplifier* when the extension was given the amplifier's address, as the
   volume control in the device setup of the amplifier zone.

### 5. Checks

```
systemctl status roonserver roonkiosk roon-display roon-cec-controller-extension
echo "scan" | cec-client -s -d 1
```

The second command lists the CEC devices seen through the Pulse-Eight adapter. Stop
`roon-cec-controller-extension.service` first: only one program can use the adapter.

## Notes

- **Kiosk start.** `roonkiosk.sh` starts the browser as soon as the display's page answers.
- **Screen mode.** Started while the television is off, X settles on an interlaced mode,
  and the television then cuts the edges of the picture. `roonkiosk.sh` leaves such a mode
  for the one that the television prefers.
- **Fullscreen.** It is forced by openbox (`rc.xml`), not asked from qutebrowser: the
  qutebrowser command `:fullscreen` is a toggle, not a state.
- **Screen saver.** A still picture left for hours marks some screens. What was
  played stays on screen 10 minutes after the music stops, and 30 minutes during a pause; then
  the page only shows the name of the display, which stays about 30 seconds at one place,
  fades out and comes back at another. Both delays are on the settings page. The screen is never black and
  never switched off: HDMI audio needs the video signal.
- **Roon restarts.** `roonkiosk.service` only *wants* `roonserver.service`, so the browser
  keeps running when Roon Server restarts.
- **No error window.** qutebrowser is started with `--no-err-windows`, so that nothing can
  open in front of the display page.
- **Display ports.** The display's page is on port 9420. Roon's own display page is on
  port 9330; it was on port 9100 in 2018.
- **Roon's page in a tile.** Its progress bar made the browser grow until it was killed at
  8 GiB. `roon-display.css` stops that animation, and `roonkiosk.sh` reloads the page if the
  browser ever shows an error.
- **Nothing from outside.** The display's own pages load their files from the NUC, and
  pictures from the Wikimedia projects. Roon's own page, when shown in a tile, asks a font
  service on the Internet for its fonts: that is Roon's doing and is left alone.
- **qutebrowser option names.** `statusbar.hide` was renamed `statusbar.show`. The
  configuration in this repository uses the new name.
- **Music shares.** The share definitions (with an encrypted password) are stored by Roon in
  `/var/roon/RoonServer/Database/Registry/Storage`.
- **DSD.** Native DSD cannot be sent over the HDMI output of the NUC, so Roon converts DSD to
  PCM for it. HDMI itself can carry DSD, and an AV amplifier that plays SACD over HDMI
  accepts it. The limit is the computer: the NUC's HDMI audio hardware and its Linux driver
  only offer PCM (16, 24 or 32 bits, up to 192 kHz and 8 channels) and pass-through of
  compressed formats such as Dolby and DTS. They have no DSD mode, so no player on the
  machine can ask for one. The conversion to PCM can stay high resolution and multichannel.
  I also tested DoP (DSD wrapped in 176.4 kHz PCM), which the NUC can send over HDMI: it did
  not work with my amplifier, which showed plain PCM and played nothing.
- **Snaps.** This machine uses no snap application. The ones Ubuntu Server may install, and
  the base snaps they bring (`core18`, `core20` and so on), can be removed with `snap remove`.
- **Roon updates need `bzip2`.** Roon Server downloads its updates as `.tar.bz2` archives and
  unpacks them with `tar`. The install script installs the package.
- **Roon updates** are installed from the Roon remote. Ubuntu security updates are installed
  by `unattended-upgrades`.

## Licence

[MIT](LICENSE), except [`images/tv-display.jpg`](images/tv-display.jpg), which contains a
photo by RobertDouglass and is under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The note of
[`display/public/icon.svg`](display/public/icon.svg) is "Music" by Noah Jacobus, in the
public domain.
