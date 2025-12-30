# Condofy

An offline-first web app — **Spotify but for Condominio 2670** — to:

- Upload Suno-exported `.mp3` files
- Read embedded **ID3 metadata** + **thumbnails (APIC album art)**
- Build playlists and play them in your browser

Everything stays local in **IndexedDB** (no server-side storage).

## Run locally

Because this app uses ES modules, serve it with a local HTTP server (don’t open `index.html` directly).

From this repo folder:

```bash
python3 -m http.server 5173
```

Then open `http://localhost:5173` in your browser.

## Notes

- The app stores full MP3 binaries in your browser database; large libraries will use significant space.
- ID3 parsing is focused on common ID3v2.3/2.4 frames (`TIT2`, `TPE1`, `TALB`, `TDRC`, `APIC`).
- You can **Export/Import** your library + playlists as JSON for backup/migration.


