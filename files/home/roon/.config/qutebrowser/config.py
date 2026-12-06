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

c.auto_save.session = False
c.changelog_after_upgrade = 'never'
