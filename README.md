# Private Cinema

A minimal, independent poster wall for one folder in the owner's OneDrive. The site signs in with the owner's Microsoft account and reads that folder through Microsoft Graph; there is no share link, password or anonymous token. No account credential, video, or real cover is committed. The public code and empty shell are visible on GitHub Pages.

## How it works

- Sign in: "Sign in with Microsoft" (PKCE, personal accounts, `msauth.mjs`). Tokens stay in this browser's localStorage. Microsoft gives browser apps a refresh token that lasts 24 hours, so about once a day the site sends you back to Microsoft; when Microsoft still knows you this is a silent redirect, otherwise it shows the account picker.
- The library folder is fixed in `onedrive.mjs` (`LIBRARY`: drive id and item id of the "Vixen" folder; an item id survives renames and moves). Graph lists it and its subfolders with thumbnails, video durations and preauthenticated download URLs. Graph omits the download URL whenever `$select` is used, so the listing asks for the default fields.
- Official covers: the browser reads each filename (label, release date, performer, scene words) and queries the label's public catalog (`www.<label>.com/graphql`) for Vixen Media Group labels: Blacked, Blacked Raw, Tushy, Tushy Raw, Vixen, Deeper, Slayed, Milfy, Wifey. This mirrors Peach's `western_artwork.py`; no Peach install or API key. A scene is accepted only when exactly one candidate fits; keywords (e.g. a category) and the video duration break ties. Remaining ties show a "Choose cover" picker; choices are kept in this browser's localStorage. See `vmg.mjs`.
- Best filename: `BlackedRaw.YY.MM.DD.Performer.Name.Scene.Title.mp4`. Label + release date is the most reliable signal.
- It displays OneDrive's video thumbnails immediately and falls back to them. Ambiguous matches are rejected rather than assigning the wrong cover.
- Clicking a card uses the browser's native video player with the temporary preauthenticated URL from the listing. On a load error, the site asks Graph for a fresh URL (re-listing the folder if needed). No video is copied to GitHub Pages.
- `?demo=1` uses an unrelated public sample to test the UI without signing in.

## Peach metadata (not read any more)

`scripts/export-peach.mjs` makes a password-encrypted catalog (`private/catalog.enc.json`). Since the switch to Microsoft sign-in (Dec 2026) the site has no password and no longer reads that file; none was ever published.

## Security

GitHub Pages is public, but the site holds nothing private: the folder id is useless without the owner's Microsoft sign-in, and Graph only answers for the signed-in owner. `noindex` only discourages search engines. The Ponflux TV app and the Conflux package still read the folder through its anonymous share link (`conflux/privatecinema.js`); the share can only be turned off once they no longer need it.

No media files are uploaded to the site. Test with `node --test tests/*.test.mjs`; the tests use fake media data.

## Cast

Only women are stored and shown. Western videos take their cast from `.conflux.json` in the shared folder (written by Vixen AutoNamer, women only); ThePornDB results are filtered by gender, and names from the official catalog (which has no gender) are used for matching but never kept.

## Performer folders

Home shows a glass folder for each performer with three or more videos (newest three covers inside, favorites first). Clicking a folder opens a tray below the folder row, in place, with all of that performer's videos (six per row on desktop; on a phone the first six, then "Show all"). Click the folder again or press Esc to close. `?folders=0` hides the row.
