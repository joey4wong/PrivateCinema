# Private Cinema

A minimal, independent poster wall for one read-only OneDrive shared folder. The share URL and any Peach metadata are encrypted before publication; no account credential, plaintext link, video, or real cover is committed. The public code and empty shell are visible on GitHub Pages.

## How it works

- On unlock, the browser decrypts `private/connection.enc.json` using the site password, then lists only the shared folder through Microsoft's anonymous-share API. The link and Badger token stay in browser memory; neither is sent to this site or included in public source code.
- Official covers: after unlocking, the browser reads each filename (label, release date, performer, scene words) and queries the label's public catalog (`www.<label>.com/graphql`) for Vixen Media Group labels: Blacked, Blacked Raw, Tushy, Tushy Raw, Vixen, Deeper, Slayed, Milfy, Wifey. This mirrors Peach's `western_artwork.py`; no Peach install or API key. A scene is accepted only when exactly one candidate fits; keywords (e.g. a category) and the video duration break ties. Remaining ties show a "Choose cover" picker; choices are kept in this browser's localStorage. See `vmg.mjs`.
- Best filename: `BlackedRaw.YY.MM.DD.Performer.Name.Scene.Title.mp4`. Label + release date is the most reliable signal.
- It displays OneDrive's video thumbnails immediately and falls back to them. A verified encrypted Peach catalog, if later exported, can replace individual titles and covers. Ambiguous matches are rejected rather than assigning the wrong cover.
- Clicking a OneDrive card uses the browser's native video player with its temporary preauthenticated URL. On a load error, the site re-lists the shared folder once to refresh that URL. No video is copied to GitHub Pages.
- `setup.html` is a local browser-side tool for making a password-encrypted share configuration. Its output alone is published; never publish the input link or password.
- `?demo=1` uses an unrelated public sample to test the UI without accessing the shared folder.

## Peach metadata (optional)

`scripts/export-peach.mjs` reads a *separately running* Peach instance's `/api/items` and `/cover` endpoints, encrypts an allowlisted catalog and individual covers, and omits Peach paths, credentials and video URLs. It does not mount or scan OneDrive itself. A strong password is required; use the **same password** as the encrypted connection file. Example after Peach has actually scraped the relevant folder:

```sh
node scripts/export-peach.mjs --url http://127.0.0.1:8900 --password-file /private/path/to/password --out ./private
```

The exporter preserves an existing encrypted connection file when replacing the metadata snapshot. Do not run this step until the Peach library is configured.

## Remembered device

After one successful unlock, the browser keeps the derived AES keys as non-extractable `CryptoKey` objects in IndexedDB (`private-cinema`), never the password. Refreshing opens the library directly, so the password form (and the password manager's save prompt) does not reappear. Changing the password/config invalidates the remembered keys automatically. To lock a device again, clear this site's data in the browser.

## Security limit

GitHub Pages is public. The password encrypts the share link, optional titles and posters, but is client-side protection rather than server authentication. Anyone who obtains the underlying anonymous OneDrive link can open it independently of this site. A strong password and keeping the link private are essential. `noindex` only discourages search engines.

No media files are uploaded to the site. Test with `node --test tests/*.test.mjs`; the tests use fake media data.

## Cast

Only women are stored and shown. Western videos take their cast from `.conflux.json` in the shared folder (written by Vixen AutoNamer, women only); ThePornDB results are filtered by gender, and names from the official catalog (which has no gender) are used for matching but never kept.

## Performer folders

Home shows a glass folder for each performer with three or more videos (newest three covers inside, favorites first). Clicking a folder opens a tray below the folder row, in place, with all of that performer's videos (six per row on desktop; on a phone the first six, then "Show all"). Click the folder again or press Esc to close. `?folders=0` hides the row.
