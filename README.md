# Private Cinema

A minimal, independent poster-wall and player shell. No OneDrive connection, media links, credentials, or real posters are included.

Open `index.html` through a local web server or GitHub Pages. The empty `catalog.json` is deliberately `[]`. A future private indexing process may supply entries with `title`, `subtitle`, `poster`, and `video` fields, but never commit private media URLs or access tokens to a public repository. The browser player currently supports formats the browser itself can play; MKV/HEVC compatibility needs separate integration and testing.

This empty static shell does not itself protect content. Before connecting private media, add real access control and keep OneDrive credentials and share links off the public site.
