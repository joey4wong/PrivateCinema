# Private Cinema

An independent, minimal poster wall and player. **No OneDrive account, share link, file listing, video, or real poster is connected.** The public homepage intentionally shows an empty library. `?demo=1` uses one public, unrelated sample video to test the UI.

## Architecture

- `app.js`: a responsive poster wall, search, locked-catalog screen, and lazy-loaded Movi Player 0.4.1. It accepts an ordinary HTTP(S) video URL when one is connected later. MKV/HEVC playback needs Range requests and CORS from the eventual video provider; neither is established by this shell.
- `scripts/export-peach.mjs`: an optional, **local-only** metadata exporter. It reads Peach's `/api/items` and `/cover`, explicitly selects title/code/id, encrypts the catalog and each cover using AES-256-GCM, and never exports the Peach file path, server token, or video URL. It does not scan or mount any cloud storage.
- `private/catalog.enc.json` and `private/covers/*.bin`: optional encrypted export files. They do not exist in this empty deployment. The browser requests a password only if a catalog exists. The password stays in memory and is never committed.
- `crypto.mjs`: browser/Node PBKDF2-SHA256 + AES-GCM implementation. Every export uses a new random salt and image nonces. A strong, unique password is required.

## Test without personal media

`node --test tests/*.test.mjs` runs an in-memory fake Peach server with a fictional title, a sample cover, and a fake API token. It verifies that the encrypted export can be unlocked and excludes the path and token. `?demo=1` exercises the poster-to-player flow with a public CC0 clip.

## Export later, only when explicitly ready

First run Peach separately and configure its own media sources. Then, on a trusted machine, set `PEACH_TOKEN` in your environment if Peach requires a token. Put a long, unique catalog password in a private file outside this repository (mode 0600). Run:

```sh
node scripts/export-peach.mjs --url http://127.0.0.1:8900 --password-file /private/path/to/password --out ./private
```

This writes encrypted metadata and covers; it does **not** connect OneDrive or supply playable video URLs. Review the generated files before publishing. Never commit the password, API token, plain metadata, OneDrive links, or video files. If Peach isn't on localhost, the exporter requires HTTPS. To replace a populated catalog with an intentionally empty one, append `--allow-empty`.

## Security limit

The shell is public on GitHub Pages. An encrypted catalog hides its titles, covers, and any future links from casual viewers only while the password is secret and strong. Client-side encryption is **not** a server-side access control system. An anonymous OneDrive share link, once known, remains accessible independently of this site. Before connecting any private media, decide on a proper private hosting/authentication design and test its access rules. `noindex` only discourages search indexing; it is not privacy protection.

The source is an original standalone UI. The vendored Movi Player file is included under its own license in `vendor/movi-player/0.4.1/`.
