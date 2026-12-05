#!/bin/bash

DISPLAY_URL=http://127.0.0.1:9330/display/
# Minutes without sound before the screen goes black.
IDLE_MINUTES=10
# An empty page with a black background. Written without spaces: qutebrowser
# takes an address with spaces for a web search.
BLACK_PAGE='data:text/html,%3Cbody%20bgcolor=black%3E'

xset -dpms
xset s off

# Plain openbox, not openbox-session: the session wrapper only adds the XDG
# autostart step, which has nothing to start here and needs PyXDG.
openbox &
unclutter -idle 10 &

# The display page answers once Roon Server is ready.
until curl -sf -o /dev/null "$DISPLAY_URL"; do
    sleep 2
done

# A still picture left for hours marks some screens. When no sound has been
# played for a while, the browser shows a black page; it goes back to the
# display page as soon as sound plays again. The screen is not switched off:
# HDMI audio needs the video signal.
blank_when_idle() {
    local idle_since=$SECONDS blanked=no
    while sleep 5; do
        if grep -qs RUNNING /proc/asound/card*/pcm*p/sub*/status; then
            idle_since=$SECONDS
            if [ "$blanked" = yes ]; then
                qutebrowser ":open $DISPLAY_URL"
                blanked=no
            fi
        elif [ "$blanked" = no ] && [ $((SECONDS - idle_since)) -ge $((IDLE_MINUTES * 60)) ]; then
            qutebrowser ":open $BLACK_PAGE"
            blanked=yes
        fi
    done
}
blank_when_idle &

# Fullscreen is forced by openbox (~/.config/openbox/rc.xml): the qutebrowser
# command ":fullscreen" is a toggle, not a state.
#
# --no-err-windows: nothing may open in front of the display page.
exec qutebrowser --override-restore --no-err-windows
