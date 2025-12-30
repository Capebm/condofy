import { $, escapeHtml, formatTime, setHidden, toast } from "./dom.js";
import { extractMp3Metadata } from "./id3.js";
import {
  addPlaylist,
  addTrack,
  deletePlaylist,
  deleteTrack,
  exportAll,
  getTrack,
  importAll,
  listPlaylists,
  listTracks,
  openDb,
  updatePlaylist,
} from "./db.js";

const els = {
  fileInput: $("#file-input"),
  exportBtn: $("#export-btn"),
  importBtn: $("#import-btn"),
  importInput: $("#import-input"),
  librarySearch: $("#library-search"),
  libraryEmpty: $("#library-empty"),
  libraryList: $("#library-list"),

  newPlaylistBtn: $("#new-playlist-btn"),
  playlistsEmpty: $("#playlists-empty"),
  playlistsList: $("#playlists-list"),

  playlistTitle: $("#playlist-title"),
  playlistMeta: $("#playlist-meta"),
  playlistActions: $("#playlist-actions"),
  playlistTracksEmpty: $("#playlist-tracks-empty"),
  playlistTracks: $("#playlist-tracks"),
  playlistPlayBtn: $("#playlist-play-btn"),
  playlistRenameBtn: $("#playlist-rename-btn"),
  playlistDeleteBtn: $("#playlist-delete-btn"),

  audio: $("#audio"),
  playerThumb: $("#player-thumb"),
  playerTitle: $("#player-title"),
  playerSubtitle: $("#player-subtitle"),
  shuffleBtn: $("#shuffle-btn"),
  prevBtn: $("#prev-btn"),
  playPauseBtn: $("#playpause-btn"),
  nextBtn: $("#next-btn"),
  seek: $("#seek"),
  timeCurrent: $("#time-current"),
  timeTotal: $("#time-total"),
  volume: $("#volume"),

  modal: $("#modal"),
  modalTitle: $("#modal-title"),
  modalBody: $("#modal-body"),
  modalOk: $("#modal-ok"),
};

/** @type {import("./db.js").openDb extends (...args:any)=>infer R ? Awaited<R> : any} */
let db;

let state = {
  tracks: /** @type {any[]} */ ([]),
  playlists: /** @type {any[]} */ ([]),
  selectedPlaylistId: /** @type {number|null} */ (null),
  filter: "",
  shuffle: false,
  // Player queue
  queue: /** @type {{type:"library"|"playlist", playlistId?: number|null, trackIds:number[]} */ ({
    type: "library",
    trackIds: [],
  }),
  currentIndex: -1,
  currentUrl: null,
};

function initials(title, artist) {
  const base = (title || artist || "MP3").trim();
  const parts = base.split(/\s+/).filter(Boolean);
  const a = (parts[0]?.[0] || "M").toUpperCase();
  const b = (parts[1]?.[0] || parts[0]?.[1] || "P").toUpperCase();
  return a + b;
}

function trackLabel(t) {
  const title = t.title || t.filename || "Untitled";
  const artist = t.artist || "Unknown artist";
  const album = t.album || "";
  return { title, subtitle: album ? `${artist} • ${album}` : artist };
}

function makeThumbNode(t) {
  const el = document.createElement("div");
  el.className = "thumb";
  if (t.pictureBytes && t.pictureMime) {
    const url = URL.createObjectURL(new Blob([t.pictureBytes], { type: t.pictureMime }));
    const img = document.createElement("img");
    img.alt = "";
    img.src = url;
    img.onload = () => URL.revokeObjectURL(url);
    el.appendChild(img);
  } else {
    const f = document.createElement("div");
    f.className = "thumb__fallback";
    f.textContent = initials(t.title, t.artist);
    el.appendChild(f);
  }
  return el;
}

function renderLibrary() {
  const q = state.filter.trim().toLowerCase();
  const tracks = q
    ? state.tracks.filter((t) => {
        const hay = `${t.title || ""} ${t.artist || ""} ${t.album || ""} ${t.filename || ""}`.toLowerCase();
        return hay.includes(q);
      })
    : state.tracks;

  setHidden(els.libraryEmpty, tracks.length !== 0);
  els.libraryList.innerHTML = "";

  for (const t of tracks) {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.id = String(t.id);

    const thumb = makeThumbNode(t);
    const meta = document.createElement("div");
    meta.className = "card__meta";
    const { title, subtitle } = trackLabel(t);
    meta.innerHTML = `<div class="card__title">${escapeHtml(title)}</div><div class="card__sub">${escapeHtml(
      subtitle,
    )}</div>`;

    const actions = document.createElement("div");
    actions.className = "card__actions";

    const playBtn = document.createElement("button");
    playBtn.className = "btn btn--primary";
    playBtn.type = "button";
    playBtn.textContent = "Play";
    playBtn.onclick = () => playFromLibrary(t.id);

    const addBtn = document.createElement("button");
    addBtn.className = "btn";
    addBtn.type = "button";
    addBtn.textContent = "Add to playlist";
    addBtn.onclick = () => addTrackToPlaylistFlow(t.id);

    const delBtn = document.createElement("button");
    delBtn.className = "btn btn--danger";
    delBtn.type = "button";
    delBtn.textContent = "Delete";
    delBtn.onclick = () => deleteTrackFlow(t.id);

    actions.append(playBtn, addBtn, delBtn);
    card.append(thumb, meta, actions);
    els.libraryList.appendChild(card);
  }
}

function renderPlaylists() {
  setHidden(els.playlistsEmpty, state.playlists.length !== 0);
  els.playlistsList.innerHTML = "";

  for (const p of state.playlists) {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.id = String(p.id);

    const thumb = document.createElement("div");
    thumb.className = "thumb";
    const f = document.createElement("div");
    f.className = "thumb__fallback";
    f.textContent = "PL";
    thumb.appendChild(f);

    const meta = document.createElement("div");
    meta.className = "card__meta";
    const count = Array.isArray(p.trackIds) ? p.trackIds.length : 0;
    meta.innerHTML = `<div class="card__title">${escapeHtml(p.name || "Playlist")}</div><div class="card__sub">${count} tracks</div>`;

    const actions = document.createElement("div");
    actions.className = "card__actions";
    const openBtn = document.createElement("button");
    openBtn.className = "btn btn--primary";
    openBtn.type = "button";
    openBtn.textContent = "Open";
    openBtn.onclick = () => selectPlaylist(p.id);
    actions.append(openBtn);

    card.append(thumb, meta, actions);
    els.playlistsList.appendChild(card);
  }
}

function renderSelectedPlaylist() {
  const p = state.selectedPlaylistId == null ? null : state.playlists.find((x) => x.id === state.selectedPlaylistId) || null;
  if (!p) {
    els.playlistTitle.textContent = "Select a playlist";
    els.playlistMeta.textContent = "";
    setHidden(els.playlistActions, true);
    setHidden(els.playlistTracksEmpty, false);
    els.playlistTracksEmpty.querySelector(".empty__title").textContent = "No playlist selected";
    els.playlistTracksEmpty.querySelector(".empty__hint").textContent = "Pick a playlist on the left to view tracks.";
    els.playlistTracks.innerHTML = "";
    return;
  }

  const ids = Array.isArray(p.trackIds) ? p.trackIds : [];
  const tracks = ids.map((id) => state.tracks.find((t) => t.id === id)).filter(Boolean);
  els.playlistTitle.textContent = p.name || "Playlist";
  els.playlistMeta.textContent = `${tracks.length} tracks`;
  setHidden(els.playlistActions, false);
  setHidden(els.playlistTracksEmpty, tracks.length !== 0);
  if (tracks.length === 0) {
    els.playlistTracksEmpty.querySelector(".empty__title").textContent = "Empty playlist";
    els.playlistTracksEmpty.querySelector(".empty__hint").textContent = "Add tracks from the Library with “Add to playlist”.";
  }

  els.playlistTracks.innerHTML = "";
  for (const t of tracks) {
    const card = document.createElement("div");
    card.className = "card";

    const thumb = makeThumbNode(t);
    const meta = document.createElement("div");
    meta.className = "card__meta";
    const { title, subtitle } = trackLabel(t);
    meta.innerHTML = `<div class="card__title">${escapeHtml(title)}</div><div class="card__sub">${escapeHtml(
      subtitle,
    )}</div>`;

    const actions = document.createElement("div");
    actions.className = "card__actions";

    const playBtn = document.createElement("button");
    playBtn.className = "btn btn--primary";
    playBtn.type = "button";
    playBtn.textContent = "Play";
    playBtn.onclick = () => playFromPlaylist(p.id, t.id);

    const rmBtn = document.createElement("button");
    rmBtn.className = "btn btn--danger";
    rmBtn.type = "button";
    rmBtn.textContent = "Remove";
    rmBtn.onclick = () => removeFromPlaylistFlow(p.id, t.id);

    actions.append(playBtn, rmBtn);
    card.append(thumb, meta, actions);
    els.playlistTracks.appendChild(card);
  }
}

async function refreshAll() {
  state.tracks = await listTracks(db);
  state.playlists = await listPlaylists(db);
  if (state.selectedPlaylistId != null && !state.playlists.some((p) => p.id === state.selectedPlaylistId)) {
    state.selectedPlaylistId = null;
  }
  renderLibrary();
  renderPlaylists();
  renderSelectedPlaylist();
}

function openModal({ title, bodyHtml, okText = "OK", onOk }) {
  els.modalTitle.textContent = title;
  els.modalBody.innerHTML = bodyHtml;
  els.modalOk.textContent = okText;
  const controller = new AbortController();
  els.modal.addEventListener(
    "close",
    () => {
      controller.abort();
    },
    { once: true },
  );
  els.modalOk.onclick = () => {
    try {
      onOk?.(controller.signal);
    } catch (e) {
      toast(String(e?.message || e));
      return;
    }
  };
  els.modal.showModal();
}

async function promptText({ title, label, placeholder = "", initial = "" }) {
  return await new Promise((resolve) => {
    openModal({
      title,
      bodyHtml: `
        <label class="card__sub">${escapeHtml(label)}</label>
        <input id="modal-input" class="input" type="text" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(
          initial,
        )}" />
      `,
      okText: "Save",
      onOk: () => {
        const input = document.getElementById("modal-input");
        const v = input ? input.value : "";
        els.modal.close();
        resolve(v);
      },
    });
    const input = document.getElementById("modal-input");
    input?.focus();
    input?.select?.();
  });
}

async function confirmDialog({ title, message, okText = "OK" }) {
  return await new Promise((resolve) => {
    openModal({
      title,
      bodyHtml: `<div>${escapeHtml(message)}</div>`,
      okText,
      onOk: () => {
        els.modal.close();
        resolve(true);
      },
    });
    els.modal.addEventListener(
      "close",
      () => resolve(false),
      { once: true },
    );
  });
}

async function handleUploadFiles(files) {
  const mp3s = [...files].filter((f) => (f.name || "").toLowerCase().endsWith(".mp3") || f.type === "audio/mpeg");
  if (mp3s.length === 0) {
    toast("No MP3 files selected.");
    return;
  }

  toast(`Importing ${mp3s.length} file(s)…`, { ms: 1500 });
  for (const f of mp3s) {
    try {
      const meta = await extractMp3Metadata(f);
      const audioBuf = await f.arrayBuffer();
      const picBuf = meta.pictureBlob ? await meta.pictureBlob.arrayBuffer() : null;

      const track = {
        createdAt: Date.now(),
        filename: f.name || "track.mp3",
        size: f.size,
        mime: f.type || "audio/mpeg",
        title: meta.title || "",
        artist: meta.artist || "",
        album: meta.album || "",
        year: meta.year || "",
        comment: meta.comment || "",
        pictureMime: meta.pictureBlob?.type || null,
        pictureBytes: picBuf,
        audioBytes: audioBuf,
      };

      await addTrack(db, track);
    } catch (e) {
      console.error(e);
      toast(`Failed importing ${f.name}: ${String(e?.message || e)}`, { ms: 3200 });
    }
  }

  await refreshAll();
  toast("Import complete.");
}

async function deleteTrackFlow(id) {
  const t = state.tracks.find((x) => x.id === id);
  const { title } = trackLabel(t || { filename: "Track" });
  const ok = await confirmDialog({ title: "Delete track", message: `Delete “${title}” from your library?`, okText: "Delete" });
  if (!ok) return;
  await deleteTrack(db, id);
  await refreshAll();
  toast("Track deleted.");
}

async function createPlaylistFlow() {
  const name = (await promptText({
    title: "New playlist",
    label: "Playlist name",
    placeholder: "My Suno favorites",
    initial: "New playlist",
  })).trim();
  if (!name) return;
  const now = Date.now();
  const p = { createdAt: now, updatedAt: now, name, trackIds: [] };
  const id = await addPlaylist(db, p);
  await refreshAll();
  await selectPlaylist(id);
  toast("Playlist created.");
}

async function selectPlaylist(id) {
  state.selectedPlaylistId = id;
  renderSelectedPlaylist();
}

async function renamePlaylistFlow() {
  const p = state.playlists.find((x) => x.id === state.selectedPlaylistId);
  if (!p) return;
  const name = (await promptText({
    title: "Rename playlist",
    label: "Playlist name",
    placeholder: "Playlist name",
    initial: p.name || "",
  })).trim();
  if (!name) return;
  p.name = name;
  p.updatedAt = Date.now();
  await updatePlaylist(db, p);
  await refreshAll();
  toast("Playlist renamed.");
}

async function deletePlaylistFlow() {
  const p = state.playlists.find((x) => x.id === state.selectedPlaylistId);
  if (!p) return;
  const ok = await confirmDialog({
    title: "Delete playlist",
    message: `Delete playlist “${p.name || "Playlist"}”?`,
    okText: "Delete",
  });
  if (!ok) return;
  await deletePlaylist(db, p.id);
  state.selectedPlaylistId = null;
  await refreshAll();
  toast("Playlist deleted.");
}

async function addTrackToPlaylistFlow(trackId) {
  if (state.playlists.length === 0) {
    toast("Create a playlist first.");
    return;
  }

  // Simple picker modal
  openModal({
    title: "Add to playlist",
    bodyHtml: `
      <div class="card__sub">Choose a playlist:</div>
      <div id="pl-picker" class="list" style="padding:0; gap:8px;"></div>
    `,
    okText: "Close",
    onOk: () => els.modal.close(),
  });

  const wrap = document.getElementById("pl-picker");
  for (const p of state.playlists) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn";
    btn.style.justifyContent = "space-between";
    btn.textContent = `${p.name || "Playlist"} (${(p.trackIds || []).length})`;
    btn.onclick = async () => {
      const ids = Array.isArray(p.trackIds) ? p.trackIds : [];
      if (!ids.includes(trackId)) {
        p.trackIds = [...ids, trackId];
        p.updatedAt = Date.now();
        await updatePlaylist(db, p);
        await refreshAll();
        toast("Added to playlist.");
      } else {
        toast("Already in that playlist.");
      }
      els.modal.close();
    };
    wrap.appendChild(btn);
  }
}

async function removeFromPlaylistFlow(playlistId, trackId) {
  const p = state.playlists.find((x) => x.id === playlistId);
  if (!p) return;
  p.trackIds = (p.trackIds || []).filter((x) => x !== trackId);
  p.updatedAt = Date.now();
  await updatePlaylist(db, p);
  await refreshAll();
  toast("Removed from playlist.");
}

function setPlayerMeta(t) {
  if (!t) {
    els.playerTitle.textContent = "Nothing playing";
    els.playerSubtitle.textContent = "Upload tracks to start";
    els.playerThumb.innerHTML = `<div class="thumb__fallback">CF</div>`;
    return;
  }
  const { title, subtitle } = trackLabel(t);
  els.playerTitle.textContent = title;
  els.playerSubtitle.textContent = subtitle;
  els.playerThumb.innerHTML = "";
  if (t.pictureBytes && t.pictureMime) {
    const url = URL.createObjectURL(new Blob([t.pictureBytes], { type: t.pictureMime }));
    const img = document.createElement("img");
    img.alt = "";
    img.src = url;
    img.onload = () => URL.revokeObjectURL(url);
    els.playerThumb.appendChild(img);
  } else {
    els.playerThumb.innerHTML = `<div class="thumb__fallback">${escapeHtml(initials(t.title, t.artist))}</div>`;
  }
}

function setQueueFromLibrary() {
  let ids = state.tracks.map((t) => t.id);
  if (state.shuffle) ids = shuffleIds(ids);
  state.queue = { type: "library", trackIds: ids };
}

function setQueueFromPlaylist(playlistId) {
  const p = state.playlists.find((x) => x.id === playlistId);
  let ids = p && Array.isArray(p.trackIds) ? p.trackIds.slice() : [];
  if (state.shuffle) ids = shuffleIds(ids);
  state.queue = { type: "playlist", playlistId, trackIds: ids };
}

function shuffleIds(ids) {
  const a = ids.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function updateShuffleUi() {
  // Reuse icon button styles: when enabled, give it the "primary" gradient.
  els.shuffleBtn.classList.toggle("icon-btn--primary", state.shuffle);
  els.shuffleBtn.title = state.shuffle ? "Shuffle: On" : "Shuffle: Off";
}

function rebuildQueueKeepingCurrent() {
  const currentId =
    state.currentIndex >= 0 && state.currentIndex < state.queue.trackIds.length ? state.queue.trackIds[state.currentIndex] : null;

  if (state.queue.type === "playlist" && state.queue.playlistId != null) setQueueFromPlaylist(state.queue.playlistId);
  else setQueueFromLibrary();

  if (currentId != null) {
    const idx = state.queue.trackIds.indexOf(currentId);
    state.currentIndex = idx >= 0 ? idx : 0;
  } else {
    state.currentIndex = state.queue.trackIds.length ? 0 : -1;
  }
}

async function loadAndPlayTrackById(id, autoplay = true) {
  const t = state.tracks.find((x) => x.id === id) || (await getTrack(db, id));
  if (!t) {
    toast("Track not found.");
    return;
  }

  // Clean old URL
  if (state.currentUrl) URL.revokeObjectURL(state.currentUrl);
  const blob = new Blob([t.audioBytes], { type: t.mime || "audio/mpeg" });
  const url = URL.createObjectURL(blob);
  state.currentUrl = url;
  els.audio.src = url;
  setPlayerMeta(t);
  if (autoplay) {
    await els.audio.play().catch(() => {});
  }
  updatePlayPauseIcon();
}

function updatePlayPauseIcon() {
  els.playPauseBtn.textContent = els.audio.paused ? "▶" : "⏸";
}

async function playFromLibrary(trackId) {
  setQueueFromLibrary();
  state.currentIndex = state.queue.trackIds.indexOf(trackId);
  await loadAndPlayTrackById(trackId, true);
}

async function playFromPlaylist(playlistId, trackId) {
  setQueueFromPlaylist(playlistId);
  state.currentIndex = state.queue.trackIds.indexOf(trackId);
  await loadAndPlayTrackById(trackId, true);
}

async function playNext(delta) {
  const ids = state.queue.trackIds || [];
  if (!ids.length) return;
  if (state.currentIndex < 0) state.currentIndex = 0;
  state.currentIndex = (state.currentIndex + delta + ids.length) % ids.length;
  await loadAndPlayTrackById(ids[state.currentIndex], true);
}

function wirePlayer() {
  updateShuffleUi();
  els.shuffleBtn.onclick = () => {
    state.shuffle = !state.shuffle;
    updateShuffleUi();
    rebuildQueueKeepingCurrent();
  };

  els.playPauseBtn.onclick = async () => {
    if (!els.audio.src) {
      if (state.tracks.length) await playFromLibrary(state.tracks[0].id);
      return;
    }
    if (els.audio.paused) await els.audio.play().catch(() => {});
    else els.audio.pause();
    updatePlayPauseIcon();
  };
  els.prevBtn.onclick = () => playNext(-1);
  els.nextBtn.onclick = () => playNext(+1);

  els.audio.addEventListener("play", updatePlayPauseIcon);
  els.audio.addEventListener("pause", updatePlayPauseIcon);
  els.audio.addEventListener("ended", () => playNext(+1));

  els.audio.addEventListener("loadedmetadata", () => {
    els.timeTotal.textContent = formatTime(els.audio.duration);
  });

  els.audio.addEventListener("timeupdate", () => {
    const cur = els.audio.currentTime || 0;
    const dur = Number.isFinite(els.audio.duration) ? els.audio.duration : 0;
    els.timeCurrent.textContent = formatTime(cur);
    if (dur > 0) els.seek.value = String(Math.round((cur / dur) * 1000));
  });

  els.seek.addEventListener("input", () => {
    const dur = Number.isFinite(els.audio.duration) ? els.audio.duration : 0;
    if (dur <= 0) return;
    const v = Number(els.seek.value) / 1000;
    els.audio.currentTime = dur * v;
  });

  els.volume.addEventListener("input", () => {
    els.audio.volume = Math.max(0, Math.min(1, Number(els.volume.value) / 100));
  });
  els.audio.volume = Number(els.volume.value) / 100;
}

function wireActions() {
  els.fileInput.addEventListener("change", async () => {
    if (els.fileInput.files) await handleUploadFiles(els.fileInput.files);
    els.fileInput.value = "";
  });

  els.librarySearch.addEventListener("input", () => {
    state.filter = els.librarySearch.value || "";
    renderLibrary();
  });

  els.newPlaylistBtn.onclick = () => createPlaylistFlow();
  els.playlistRenameBtn.onclick = () => renamePlaylistFlow();
  els.playlistDeleteBtn.onclick = () => deletePlaylistFlow();
  els.playlistPlayBtn.onclick = async () => {
    const p = state.playlists.find((x) => x.id === state.selectedPlaylistId);
    const ids = p?.trackIds || [];
    if (!ids.length) {
      toast("Playlist is empty.");
      return;
    }
    await playFromPlaylist(p.id, ids[0]);
  };

  els.exportBtn.onclick = async () => {
    const payload = await exportAll(db);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `condofy-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  els.importBtn.onclick = () => els.importInput.click();
  els.importInput.addEventListener("change", async () => {
    const f = els.importInput.files?.[0];
    els.importInput.value = "";
    if (!f) return;
    try {
      const txt = await f.text();
      const payload = JSON.parse(txt);
      await importAll(db, payload);
      await refreshAll();
      toast("Import complete.");
    } catch (e) {
      console.error(e);
      toast(`Import failed: ${String(e?.message || e)}`, { ms: 3200 });
    }
  });
}

async function main() {
  db = await openDb();
  wirePlayer();
  wireActions();
  await refreshAll();
  setPlayerMeta(null);
}

main().catch((e) => {
  console.error(e);
  toast(`App failed to start: ${String(e?.message || e)}`, { ms: 4000 });
});


