# PrivateCinema for Conflux

Conflux 3 extension package that shows the shared OneDrive library with landscape artwork.

- Install: Conflux > Extensions > Installed > + > Install from URL:
  `https://joey4wong.github.io/PrivateCinema/conflux/privatecinema.js`
  (or add the subscription `https://joey4wong.github.io/PrivateCinema/conflux/catalog.json`).
- Package Settings: paste the OneDrive view-only share link of the library folder.
- Widgets: `PrivateCinema` (backdrop-rail, extra large) and `PrivateCinema Spotlight` (backdrop-hero).
  Tap the widget title for the full-screen landscape grid with label tabs and search.
- Data: `Name-fanart.jpg` (landscape art) and `.conflux.json` (titles, cast, label, date, description), both written by
  Vixen AutoNamer; falls back to `.cinema-meta.json`, the `.nfo` and the file name.
- When updating the script, bump `version` in both `privatecinema.js` and `catalog.json`.
