# Condofy

An offline-first web app — **Spotify but for Condominio 2670** — to:

- Upload Suno-exported `.mp3` files
- Read embedded **ID3 metadata** + **thumbnails (APIC album art)**
- Build playlists and play them in your browser

Everything stays local in **IndexedDB** (no server-side storage).

## Supabase (email auth + per-user storage)

Condofy supports an optional **Supabase mode**:

- **Email + password auth** (good for a shared condo account)
- Each user’s tracks + playlists are stored privately (RLS + private Storage bucket)

### 1) Create Supabase resources

- Create a Supabase project
- In **Storage**, create a **private** bucket named **`condofy`**
- In **SQL Editor**, run:
  - `supabase/schema.sql`

### 1.5) Create the shared condo user (once)

In Supabase:

- **Authentication → Users → Add user**
- Create something like `condominio2670@yourdomain.com` with a strong shared password

### 2) Configure the frontend

Edit:

- `src/config.js`

Set:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Then reload the app and click **Sign in**.

## Deploy to GitHub Pages

1. **In GitHub**: Go to your repo → **Settings → Pages**
2. **Source**: Select **Deploy from a branch**
3. **Branch**: Choose `main` / **Folder**: `/ (root)**
4. **Save** → GitHub will build and deploy

Your app will be live at:

**`https://capebm.github.io/condofy/`**

> ⚠️ **Important**: After enabling Pages, update your Supabase **Authentication → URL Configuration**:
> - **Site URL**: `https://capebm.github.io/condofy/`
> - **Redirect URLs**: Add `https://capebm.github.io/condofy/**`

## Run locally

Because this app uses ES modules, serve it with a local HTTP server (don't open `index.html` directly).

From this repo folder:

```bash
python3 -m http.server 5173
```

Then open `http://localhost:5173` in your browser.

## Notes

- The app stores full MP3 binaries in your browser database; large libraries will use significant space.
- ID3 parsing is focused on common ID3v2.3/2.4 frames (`TIT2`, `TPE1`, `TALB`, `TDRC`, `APIC`).
- You can **Export/Import** your library + playlists as JSON for backup/migration.


