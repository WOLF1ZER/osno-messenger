import { useEffect, useState } from "react";
import { signFileUrl } from "./api";
import { decryptFile } from "./e2ee";

// Private files need short-lived signed URLs. Cache them so each file is signed once per ~50 min.
const cache = new Map(); // path -> { url, expires } | Promise

const getUrl = (path) => {
  const hit = cache.get(path);
  if (hit instanceof Promise) return hit;
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.url);
  const p = signFileUrl(path)
    .then((url) => {
      cache.set(path, { url, expires: Date.now() + 50 * 60_000 });
      return url;
    })
    .catch((err) => {
      cache.delete(path);
      throw err;
    });
  cache.set(path, p);
  return p;
};

// End-to-end encrypted files: download the locked bytes, unlock them here, show a local blob URL.
// Kept for the session (blob URLs only exist in this tab).
const plainCache = new Map(); // path -> objectURL | Promise
const MAX_PLAIN = 150;

const getPlainUrl = (path, fileKey, fileIv, mimeType, fileFormat) => {
  const hit = plainCache.get(path);
  if (hit) return hit instanceof Promise ? hit : Promise.resolve(hit);
  const p = getUrl(path)
    .then((url) => fetch(url))
    .then((res) => {
      if (!res.ok) throw new Error(`download failed (${res.status})`);
      return res.arrayBuffer();
    })
    .then((bytes) => decryptFile(bytes, fileKey, fileIv, mimeType || "application/octet-stream", fileFormat))
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      plainCache.set(path, url);
      if (plainCache.size > MAX_PLAIN) {
        const [oldPath, oldUrl] = plainCache.entries().next().value;
        plainCache.delete(oldPath);
        if (typeof oldUrl === "string") URL.revokeObjectURL(oldUrl);
      }
      return url;
    })
    .catch((err) => {
      plainCache.delete(path);
      throw err;
    });
  plainCache.set(path, p);
  return p;
};

/** The original (decrypted) file of a message, e.g. to forward it. */
export const getPlainBlob = async (message) => {
  const { localUrl, filePath, fileKey, fileIv, mimeType, fileFormat } = message;
  if (localUrl) return (await fetch(localUrl)).blob();
  if (!filePath) throw new Error("This message has no file.");
  const bytes = await (await fetch(await getUrl(filePath))).arrayBuffer();
  return fileKey ? decryptFile(bytes, fileKey, fileIv, mimeType || "application/octet-stream", fileFormat) : new Blob([bytes], { type: mimeType || "" });
};

const cachedNow = (path, encrypted) => {
  if (!path) return null;
  if (encrypted) {
    const hit = plainCache.get(path);
    return typeof hit === "string" ? hit : null;
  }
  const hit = cache.get(path);
  return hit && !(hit instanceof Promise) && hit.expires > Date.now() ? hit.url : null;
};

/** URL for a message's file: the local preview while uploading, otherwise a (decrypted) URL. */
export const useFileUrl = (message) => {
  const { localUrl, filePath, fileKey, fileIv, mimeType, fileFormat } = message ?? {};
  const [url, setUrl] = useState(() => localUrl ?? cachedNow(filePath, Boolean(fileKey)));

  useEffect(() => {
    if (localUrl) return setUrl(localUrl);
    if (!filePath) return;
    let alive = true;
    (fileKey ? getPlainUrl(filePath, fileKey, fileIv, mimeType, fileFormat) : getUrl(filePath))
      .then((u) => alive && setUrl(u))
      .catch((e) => console.error("Could not load file", e));
    return () => {
      alive = false;
    };
  }, [localUrl, filePath, fileKey, fileIv, mimeType, fileFormat]);

  return url;
};
