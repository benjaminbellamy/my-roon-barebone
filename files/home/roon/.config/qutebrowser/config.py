# qutebrowser configuration for the kiosk

# Settings come from this file only, not from autoconfig.yml.
config.load_autoconfig(False)

c.statusbar.show = 'never'
c.tabs.show = 'multiple'

# The page of the roon-display service, which runs on the same machine.
c.url.default_page = 'http://127.0.0.1:9420/'
c.url.start_pages = ['http://127.0.0.1:9420/']

# Roon's own page can be shown in a tile. This stops one of its animations,
# which made the browser grow until it was killed. The path is relative to this file's directory.
c.content.user_stylesheets = ['roon-display.css']

# Nothing is asked from outside this machine, except pictures from the
# Wikimedia projects. Roon's own page, shown in a tile, asks a font service on
# the Internet for its fonts: the ones installed here are used instead.
from qutebrowser.api import interceptor

OUTSIDE_ALLOWED = ('.wikimedia.org', '.wikipedia.org')


def only_local(request):
    url = request.request_url
    if url.scheme() not in ('http', 'https', 'ws', 'wss'):
        return
    host = url.host()
    if host in ('127.0.0.1', 'localhost') or host.endswith(OUTSIDE_ALLOWED):
        return
    request.block()


interceptor.register(only_local)

c.auto_save.session = False
c.changelog_after_upgrade = 'never'
