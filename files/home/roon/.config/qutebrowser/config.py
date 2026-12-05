# qutebrowser configuration for the kiosk

# Settings come from this file only, not from autoconfig.yml.
config.load_autoconfig(False)

c.statusbar.show = 'never'
c.tabs.show = 'multiple'

# Roon's display page. Roon Server runs on the same machine.
c.url.default_page = 'http://127.0.0.1:9330/display/'
c.url.start_pages = ['http://127.0.0.1:9330/display/']

c.auto_save.session = False
c.changelog_after_upgrade = 'never'
