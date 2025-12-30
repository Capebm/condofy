// Minimal ID3v2 parser: extracts common text frames + APIC (album art).
// Works with most Suno-exported MP3s that embed metadata + thumbnail.

function u32be(view, off) {
  return (
    (view.getUint8(off) << 24) |
    (view.getUint8(off + 1) << 16) |
    (view.getUint8(off + 2) << 8) |
    view.getUint8(off + 3)
  ) >>> 0;
}

function synchsafeToInt(b0, b1, b2, b3) {
  return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
}

function decodeText(bytes, encodingByte) {
  // 0: ISO-8859-1, 1: UTF-16 with BOM, 2: UTF-16BE, 3: UTF-8
  try {
    if (encodingByte === 0) {
      // Latin-1 isn't universally supported by TextDecoder on older browsers, but on modern it's fine.
      return new TextDecoder("iso-8859-1").decode(bytes).replace(/\u0000+$/g, "").trim();
    }
    if (encodingByte === 1) return new TextDecoder("utf-16").decode(bytes).replace(/\u0000+$/g, "").trim();
    if (encodingByte === 2) return new TextDecoder("utf-16be").decode(bytes).replace(/\u0000+$/g, "").trim();
    return new TextDecoder("utf-8").decode(bytes).replace(/\u0000+$/g, "").trim();
  } catch {
    return new TextDecoder().decode(bytes).replace(/\u0000+$/g, "").trim();
  }
}

function readNullTerminated(bytes, start, encodingByte) {
  // Return { text, next } where next is index after terminator.
  // For UTF-16* strings, terminator is 2x null.
  if (encodingByte === 1 || encodingByte === 2) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) {
        const text = decodeText(bytes.slice(start, i), encodingByte);
        return { text, next: i + 2 };
      }
    }
    return { text: decodeText(bytes.slice(start), encodingByte), next: bytes.length };
  }
  for (let i = start; i < bytes.length; i++) {
    if (bytes[i] === 0) {
      const text = decodeText(bytes.slice(start, i), encodingByte);
      return { text, next: i + 1 };
    }
  }
  return { text: decodeText(bytes.slice(start), encodingByte), next: bytes.length };
}

function parseApic(frameBytes) {
  // APIC: [encoding][MIME]\0[picType][desc]\0[imageData]
  // https://id3.org/id3v2.3.0#Attached_picture
  if (frameBytes.length < 4) return null;
  const enc = frameBytes[0];
  const { text: mime, next: afterMime } = readNullTerminated(frameBytes, 1, 0);
  const picType = frameBytes[afterMime] ?? 0;
  const { text: desc, next: afterDesc } = readNullTerminated(frameBytes, afterMime + 1, enc);
  const imageBytes = frameBytes.slice(afterDesc);
  if (!imageBytes.length) return null;
  const type = mime && mime.includes("/") ? mime : "image/jpeg";
  const blob = new Blob([imageBytes], { type });
  return { mime: type, picType, desc, blob };
}

function parseTextFrame(frameBytes) {
  if (!frameBytes.length) return "";
  const enc = frameBytes[0];
  const txt = decodeText(frameBytes.slice(1), enc);
  return txt;
}

function parseId3v2(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  if (view.byteLength < 10) return null;
  if (String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2)) !== "ID3") return null;
  const verMajor = view.getUint8(3);
  const verRev = view.getUint8(4);
  const flags = view.getUint8(5);
  const tagSize = synchsafeToInt(view.getUint8(6), view.getUint8(7), view.getUint8(8), view.getUint8(9));
  const headerSize = 10;
  let off = headerSize;
  const end = Math.min(view.byteLength, headerSize + tagSize);

  // Extended header (ID3v2.3/2.4)
  const hasExtended = (flags & 0x40) !== 0;
  if (hasExtended && off + 4 <= end) {
    let extSize = u32be(view, off);
    // In v2.4 the ext header size is synchsafe; accept both by sanity-check.
    if (extSize > end - off) {
      extSize = synchsafeToInt(view.getUint8(off), view.getUint8(off + 1), view.getUint8(off + 2), view.getUint8(off + 3));
    }
    if (extSize > 0 && extSize <= end - off) off += extSize;
  }

  const out = {
    version: `${verMajor}.${verRev}`,
    title: "",
    artist: "",
    album: "",
    year: "",
    comment: "",
    raw: {},
    picture: null, // { blob, mime, ... }
  };

  // Frame parsing differs by version. We'll support v2.3/v2.4 main frames with 10-byte headers.
  while (off + 10 <= end) {
    const id = String.fromCharCode(
      view.getUint8(off),
      view.getUint8(off + 1),
      view.getUint8(off + 2),
      view.getUint8(off + 3),
    );
    // Padding: 0x00 id
    if (!id.trim() || id === "\u0000\u0000\u0000\u0000") break;

    let size = 0;
    if (verMajor === 4) {
      size = synchsafeToInt(view.getUint8(off + 4), view.getUint8(off + 5), view.getUint8(off + 6), view.getUint8(off + 7));
    } else {
      size = u32be(view, off + 4);
    }
    const flags1 = view.getUint8(off + 8);
    const flags2 = view.getUint8(off + 9);
    const frameStart = off + 10;
    const frameEnd = frameStart + size;
    if (size <= 0 || frameEnd > end) break;

    // Skip unsupported compressed/encrypted frames (rare for our use case)
    const isEncrypted = (flags2 & 0x04) !== 0;
    const isCompressed = (flags2 & 0x08) !== 0;
    if (!isEncrypted && !isCompressed) {
      const frameBytes = new Uint8Array(arrayBuffer.slice(frameStart, frameEnd));

      if (id === "APIC") {
        const pic = parseApic(frameBytes);
        if (pic && !out.picture) out.picture = pic;
      } else if (id.startsWith("T")) {
        const val = parseTextFrame(frameBytes);
        out.raw[id] = val;
      } else if (id === "COMM") {
        // COMM: [encoding][lang(3)][desc]\0[text]
        if (frameBytes.length >= 5) {
          const enc = frameBytes[0];
          const { next: afterDesc } = readNullTerminated(frameBytes, 4, enc);
          const txt = decodeText(frameBytes.slice(afterDesc), enc);
          out.comment = txt;
          out.raw[id] = txt;
        }
      }
    }

    off = frameEnd;
    void flags1; // reserved
  }

  // Map common tags
  out.title = out.raw.TIT2 || out.raw.TT2 || "";
  out.artist = out.raw.TPE1 || out.raw.TP1 || "";
  out.album = out.raw.TALB || out.raw.TAL || "";
  out.year = out.raw.TDRC || out.raw.TYER || out.raw.TDRL || "";
  return out;
}

export async function extractMp3Metadata(fileOrBlob) {
  const blob = fileOrBlob instanceof Blob ? fileOrBlob : new Blob([fileOrBlob]);
  // Read first 512KB; ID3 tags + APIC are typically at the head.
  const head = await blob.slice(0, 512 * 1024).arrayBuffer();
  const tag = parseId3v2(head);
  if (!tag) {
    return {
      title: "",
      artist: "",
      album: "",
      year: "",
      comment: "",
      pictureBlob: null,
      id3: null,
    };
  }
  return {
    title: tag.title,
    artist: tag.artist,
    album: tag.album,
    year: tag.year,
    comment: tag.comment,
    pictureBlob: tag.picture?.blob ?? null,
    id3: tag,
  };
}


