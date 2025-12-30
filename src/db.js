const DB_NAME = "condofy";
const DB_VERSION = 1;

// Stores:
// - tracks: { id, createdAt, filename, size, mime, sha1?, title, artist, album, year, pictureMime, pictureBytes, audioBytes }
// - playlists: { id, createdAt, updatedAt, name, trackIds: number[] }

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB request failed"));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

export async function openDb() {
  const req = indexedDB.open(DB_NAME, DB_VERSION);
  req.onupgradeneeded = () => {
    const db = req.result;

    const tracks = db.createObjectStore("tracks", { keyPath: "id", autoIncrement: true });
    tracks.createIndex("createdAt", "createdAt", { unique: false });
    tracks.createIndex("title", "title", { unique: false });
    tracks.createIndex("artist", "artist", { unique: false });
    tracks.createIndex("album", "album", { unique: false });
    tracks.createIndex("filename", "filename", { unique: false });

    const playlists = db.createObjectStore("playlists", { keyPath: "id", autoIncrement: true });
    playlists.createIndex("updatedAt", "updatedAt", { unique: false });
    playlists.createIndex("name", "name", { unique: false });
  };
  return await reqToPromise(req);
}

export async function listTracks(db) {
  const tx = db.transaction(["tracks"], "readonly");
  const store = tx.objectStore("tracks");
  const req = store.getAll();
  const rows = await reqToPromise(req);
  await txDone(tx);
  // Newest first
  rows.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  return rows;
}

export async function getTrack(db, id) {
  const tx = db.transaction(["tracks"], "readonly");
  const row = await reqToPromise(tx.objectStore("tracks").get(id));
  await txDone(tx);
  return row || null;
}

export async function addTrack(db, track) {
  const tx = db.transaction(["tracks"], "readwrite");
  const id = await reqToPromise(tx.objectStore("tracks").add(track));
  await txDone(tx);
  return id;
}

export async function deleteTrack(db, id) {
  const tx = db.transaction(["tracks"], "readwrite");
  tx.objectStore("tracks").delete(id);
  // Also remove from playlists
  const playlists = await reqToPromise(tx.objectStore("playlists").getAll());
  for (const p of playlists) {
    if (Array.isArray(p.trackIds) && p.trackIds.includes(id)) {
      p.trackIds = p.trackIds.filter((x) => x !== id);
      p.updatedAt = Date.now();
      tx.objectStore("playlists").put(p);
    }
  }
  await txDone(tx);
}

export async function listPlaylists(db) {
  const tx = db.transaction(["playlists"], "readonly");
  const rows = await reqToPromise(tx.objectStore("playlists").getAll());
  await txDone(tx);
  rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return rows;
}

export async function addPlaylist(db, playlist) {
  const tx = db.transaction(["playlists"], "readwrite");
  const id = await reqToPromise(tx.objectStore("playlists").add(playlist));
  await txDone(tx);
  return id;
}

export async function updatePlaylist(db, playlist) {
  const tx = db.transaction(["playlists"], "readwrite");
  await reqToPromise(tx.objectStore("playlists").put(playlist));
  await txDone(tx);
}

export async function deletePlaylist(db, id) {
  const tx = db.transaction(["playlists"], "readwrite");
  tx.objectStore("playlists").delete(id);
  await txDone(tx);
}

export async function exportAll(db) {
  const [tracks, playlists] = await Promise.all([listTracks(db), listPlaylists(db)]);
  // Convert ArrayBuffers to base64 for portability
  const tracksOut = tracks.map((t) => ({
    ...t,
    audioBytes: t.audioBytes ? arrayBufferToBase64(t.audioBytes) : null,
    pictureBytes: t.pictureBytes ? arrayBufferToBase64(t.pictureBytes) : null,
  }));
  return { version: 1, exportedAt: Date.now(), tracks: tracksOut, playlists };
}

export async function importAll(db, payload) {
  if (!payload || payload.version !== 1 || !Array.isArray(payload.tracks) || !Array.isArray(payload.playlists)) {
    throw new Error("Invalid import file.");
  }
  const tx = db.transaction(["tracks", "playlists"], "readwrite");
  const tracksStore = tx.objectStore("tracks");
  const playlistsStore = tx.objectStore("playlists");

  // Clear existing
  tracksStore.clear();
  playlistsStore.clear();

  // Reinsert with original ids
  for (const t of payload.tracks) {
    const row = { ...t };
    if (row.audioBytes) row.audioBytes = base64ToArrayBuffer(row.audioBytes);
    if (row.pictureBytes) row.pictureBytes = base64ToArrayBuffer(row.pictureBytes);
    tracksStore.put(row);
  }
  for (const p of payload.playlists) playlistsStore.put(p);

  await txDone(tx);
}

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function base64ToArrayBuffer(b64) {
  const bin = atob(String(b64));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}


