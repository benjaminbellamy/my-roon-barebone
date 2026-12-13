#!/bin/bash

# The page of the roon-display service.
DISPLAY_URL=http://127.0.0.1:9420/

xset -dpms
xset s off

# Plain openbox, not openbox-session: the session wrapper only adds the XDG
# autostart step, which has nothing to start here and needs PyXDG.
openbox &
unclutter -idle 10 &

# The browser would show an error if it opened the page before the service answers.
until curl -sf -o /dev/null "$DISPLAY_URL"; do
    sleep 2
done

# When the process that draws the page dies (it happened after it had grown
# to 8 GiB), qutebrowser shows an error page and stays on it.
reopen_after_error() {
    if xwininfo -root -tree | grep -q '"Error loading .* - qutebrowser"'; then
        qutebrowser ":open $DISPLAY_URL"
    fi
}

# Started while the television is off, X settles on an interlaced mode, and
# the television then cuts the edges of the picture. "--auto" takes the mode
# that the television prefers, as soon as it tells it.
leave_interlaced_mode() {
    xrandr | awk '/ connected/ { output = $1 } /^ +[0-9]+x[0-9]+i .*\*/ { print output }' |
        while read -r output; do
            xrandr --output "$output" --auto
        done
}

keep_watch() {
    while sleep 5; do
        reopen_after_error
        leave_interlaced_mode
    done
}
keep_watch &

# Fullscreen is forced by openbox (~/.config/openbox/rc.xml): the qutebrowser
# command ":fullscreen" is a toggle, not a state.
#
# --no-err-windows: nothing may open in front of the display page.
exec qutebrowser --override-restore --no-err-windows
