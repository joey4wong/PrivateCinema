# AutoSub for Private Cinema

Run this optional tool on your Mac, not on GitHub Pages. It downloads a video to a temporary directory with rclone, extracts and splits the audio with FFmpeg, and sends only MP3 chunks to Qwen's Beijing speech recognition endpoint. No Qwen translation endpoint is used. It saves an English `.en.srt` alongside the video on OneDrive; the player can pick it up there.

## Setup

- Install Python 3.9+, FFmpeg and rclone. Set up a OneDrive remote in rclone with access to the intended folder.
- Set `AUTOSUB_REMOTE` to the configured remote and folder, for example `myremote:Media/Library`. Optionally set `AUTOSUB_RCLONE` to the path of your rclone executable.
- Supply `QWEN_API_KEY` through your shell's secret-management setup, or configure a macOS Keychain item with service `qwen-autosub` and account `autosub`. Do not commit credentials or rclone configuration.
- Before processing, verify your Beijing-region free allowances and enable stop-on-exhaustion in Qwen for **every** ASR model the script may use. They are tried in this order, moving on when one runs low:
  1. `qwen3-asr-flash-filetrans` (billed per second of speech)
  2. `qwen-audio-3.1-asr-flash-filetrans` (billed in tokens, roughly 20-30 per second of speech)
  3. `fun-asr` (does not report usage; the ledger estimates it from the speech found)
  4. `fun-asr-flash-2026-06-15` (billed on the whole audio length, so it is only the last fallback)
  `--verified-free-quota` confirms that you did this; the script cannot verify the console settings.
  Its per-model usage ledger is only an estimate and does not see calls from other clients or account-specific expiration dates.

```sh
export AUTOSUB_REMOTE='myremote:Media/Library'
python3 scripts/autosub.py --status
python3 scripts/autosub.py --limit 1 --verified-free-quota
```

`--only` filters by a filename substring, `--lang ja` or `--lang en` sets an explicit language hint, and `--force` allows reprocessing and replacement. Omit `--limit` to process all eligible files. Keep enough local disk space for a complete video download and temporary audio.

## Japanese dialogue

For Japanese content, the script exports a numbered transcript to `todo/<stem>.ja.txt` under `AUTOSUB_HOME` (default `~/.local/share/privatecinema-autosub`). Create a sibling `todo/<stem>.en.txt` with one `ID<TAB>English sentence` per original ID and no header. Use `-` for confirmed recognition noise to omit that cue. Then run:

```sh
python3 scripts/autosub.py --apply
```

The script validates IDs and reuses the saved timestamps. English speech can be published directly. `--apply` and recognition are mutually exclusive within the same state directory. The script does not schedule or invoke a translation model. Keep local logs, transcripts, caches and subtitle outputs out of version control.

The batch stops after three videos fail in a row, so a network or quota problem does not keep downloading full videos.
