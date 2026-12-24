import crypto from "node:crypto";
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

export const DEFAULT_BASE_URL = "https://eu-api.exactplaces.com";
export const MAX_FILE_BYTES = 512 * 1024;
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;

export const SKIPPED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  "vendor",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  "coverage",
  "target",
  "__pycache__",
  ".venv",
  "venv"
]);

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".tiff", ".avif",
  ".pdf", ".zip", ".gz", ".tar", ".tgz", ".bz2", ".xz", ".7z", ".rar",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".mp3", ".mp4", ".mov", ".avi", ".mkv", ".webm", ".wav", ".ogg",
  ".exe", ".dll", ".so", ".dylib", ".bin", ".o", ".a", ".wasm", ".pyc",
  ".sqlite", ".sqlite3", ".db", ".pbf", ".mbtiles", ".pmtiles"
]);

export function normalizeBaseUrl(baseUrl = DEFAULT_BASE_URL) {
  const rawInput = baseUrl === undefined || baseUrl === null ? DEFAULT_BASE_URL : String(baseUrl);
  if (CONTROL_CHAR_RE.test(rawInput)) {
    throw new Error("Invalid baseUrl: ASCII control characters are not allowed.");
  }
  const raw = rawInput.trim() || DEFAULT_BASE_URL;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Invalid baseUrl: must be a valid HTTPS URL.");
  }
  const hostname = parsed.hostname.toLowerCase();
  const isLoopback =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) {
    throw new Error(
      "Insecure baseUrl: HTTPS is required (except http://localhost or http://127.0.0.1 for local development)."
    );
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    raw.includes("?") ||
    raw.includes("#")
  ) {
    throw new Error("Invalid baseUrl: credentials, query parameters, and fragments are not allowed.");
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

function getBaseHostAndPath(normalizedBaseUrl) {
  const parsed = new URL(normalizedBaseUrl);
  return `${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
}

export function buildMigrationRules(baseUrl = DEFAULT_BASE_URL) {
  const normalized = normalizeBaseUrl(baseUrl);
  const hostPath = getBaseHostAndPath(normalized);

  return [
    {
      id: "google-place-autocomplete",
      provider: "google",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?maps\.googleapis\.com\/maps\/api\/place\/autocomplete(?:\/json)?/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/google/autocomplete`,
      note: "Replace Google Places Autocomplete with ExactPlaces drop-in /v1/google/autocomplete (send API key via Authorization: Bearer or key param)."
    },
    {
      id: "google-place-details",
      provider: "google",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?maps\.googleapis\.com\/maps\/api\/place\/details(?:\/json)?/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/google/details`,
      note: "Replace Google Place Details with ExactPlaces drop-in /v1/google/details."
    },
    {
      id: "google-geocode",
      provider: "google",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?maps\.googleapis\.com\/maps\/api\/geocode(?:\/json)?/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/google/geocode`,
      note: "Replace Google Geocoding API with ExactPlaces /v1/google/geocode."
    },
    {
      id: "google-directions",
      provider: "google",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?maps\.googleapis\.com\/maps\/api\/directions(?:\/json)?/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/route`,
      note: "Replace Google Directions API with ExactPlaces /v1/route."
    },
    {
      id: "google-distancematrix",
      provider: "google",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?maps\.googleapis\.com\/maps\/api\/distancematrix(?:\/json)?/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/matrix`,
      note: "Replace Google Distance Matrix API with ExactPlaces /v1/matrix (server-side sk_live_ key via Authorization: Bearer)."
    },
    {
      id: "google-places-v1-autocomplete",
      provider: "google",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?places\.googleapis\.com\/v1\/places:autocomplete/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/places:autocomplete`,
      note: "Replace Google Places API (New) autocomplete with ExactPlaces /v1/places:autocomplete."
    },
    {
      id: "google-places-v1-search",
      provider: "google",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?places\.googleapis\.com\/v1\/places:(?:searchText|searchNearby)/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/places`,
      note: "Replace Google Places API (New) text/nearby search with ExactPlaces /v1/places."
    },
    {
      id: "google-places-v1-root",
      provider: "google",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?places\.googleapis\.com\/v1\/places(?![:\w-])/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/places`,
      note: "Replace Google Places API (New) resource endpoint with ExactPlaces /v1/places."
    },
    {
      id: "mapbox-geocoding-v5",
      provider: "mapbox",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?api\.mapbox\.com\/geocoding\/v5\/mapbox\.places/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/mapbox/geocoding/v5/mapbox.places`,
      note: "Replace Mapbox Geocoding v5 with ExactPlaces /v1/mapbox/geocoding/v5/mapbox.places."
    },
    {
      id: "mapbox-geocoding-v6",
      provider: "mapbox",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?api\.mapbox\.com\/search\/geocode\/v6/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/mapbox/search/geocode/v6`,
      note: "Replace Mapbox Geocoding v6 with ExactPlaces /v1/mapbox/search/geocode/v6."
    },
    {
      id: "here-geocode-v1",
      provider: "here",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?geocode\.search\.hereapi\.com\/v1\/geocode/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/here/geocode`,
      note: "Replace HERE Geocode v1 with ExactPlaces /v1/here/geocode."
    },
    {
      id: "here-autosuggest-v1",
      provider: "here",
      pattern: /(?<![A-Za-z0-9._-])(https?:\/\/)?autosuggest\.search\.hereapi\.com\/v1\/autosuggest/g,
      replace: (_match, scheme) => `${scheme ? normalized : hostPath}/v1/here/autosuggest`,
      note: "Replace HERE Autosuggest v1 with ExactPlaces /v1/here/autosuggest."
    }
  ];
}

export function assertNoPathTraversal(targetPath) {
  if (typeof targetPath !== "string" || !targetPath.trim()) {
    throw new Error("Invalid target path: path must be a non-empty string.");
  }
  if (targetPath.includes("\0")) {
    throw new Error("Invalid target path: NUL bytes are not allowed.");
  }
  const segments = targetPath.split(/[\\/]+/);
  if (segments.includes("..")) {
    throw new Error(`Path traversal rejected: '${targetPath}' contains '..' segments.`);
  }
}

export function isPathInside(rootReal, candidateReal) {
  const rel = path.relative(rootReal, candidateReal);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function isLikelyBinaryBuffer(buf) {
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

export function rewriteContent(content, rules) {
  const lines = content.split(/\r?\n/);
  const hits = [];
  let updated = content;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineText = lines[lineIdx];
    for (const rule of rules) {
      rule.pattern.lastIndex = 0;
      let match;
      while ((match = rule.pattern.exec(lineText)) !== null) {
        const replacement = rule.replace(match[0], match[1]);
        hits.push({
          line: lineIdx + 1,
          column: match.index + 1,
          provider: rule.provider,
          ruleId: rule.id,
          original: match[0],
          replacement,
          note: rule.note
        });
      }
    }
  }

  if (hits.length > 0) {
    for (const rule of rules) {
      rule.pattern.lastIndex = 0;
      updated = updated.replace(rule.pattern, rule.replace);
    }
  }

  return { hits, updated, changed: updated !== content };
}

export function generateUnifiedDiff(relPath, before, after, contextLines = 2) {
  if (before === after) return "";
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  const maxLen = Math.max(oldLines.length, newLines.length);
  const changedIndices = [];

  for (let i = 0; i < maxLen; i++) {
    if (oldLines[i] !== newLines[i]) {
      changedIndices.push(i);
    }
  }
  if (changedIndices.length === 0) return "";

  const ranges = [];
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(maxLen - 1, idx + contextLines);
    if (ranges.length > 0 && start <= ranges[ranges.length - 1].end + 1) {
      ranges[ranges.length - 1].end = Math.max(ranges[ranges.length - 1].end, end);
    } else {
      ranges.push({ start, end });
    }
  }

  const out = [`--- a/${relPath}`, `+++ b/${relPath}`];
  for (const range of ranges) {
    const hunkLines = [];
    let oldCount = 0;
    let newCount = 0;
    for (let i = range.start; i <= range.end; i++) {
      const oldLine = oldLines[i];
      const newLine = newLines[i];
      if (oldLine === newLine) {
        if (oldLine !== undefined) {
          hunkLines.push(` ${oldLine}`);
          oldCount++;
          newCount++;
        }
      } else {
        if (oldLine !== undefined) {
          hunkLines.push(`-${oldLine}`);
          oldCount++;
        }
        if (newLine !== undefined) {
          hunkLines.push(`+${newLine}`);
          newCount++;
        }
      }
    }
    const oldStart = range.start + 1;
    const newStart = range.start + 1;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    out.push(...hunkLines);
  }
  return out.join("\n");
}

/**
 * Safely scans (and optionally rewrites when apply === true) a directory for
 * Google Maps, Mapbox, and HERE API URLs.
 */
export async function scanRepository(targetDir, options = {}) {
  const {
    apply = false,
    baseUrl = DEFAULT_BASE_URL,
    allowedRoot = null,
    maxFileBytes = MAX_FILE_BYTES
  } = options;

  assertNoPathTraversal(targetDir);
  const rules = buildMigrationRules(baseUrl);
  const resolvedTarget = path.resolve(targetDir);
  const rootReal = await fs.realpath(resolvedTarget);

  if (allowedRoot !== null && allowedRoot !== undefined) {
    const allowedReal = await fs.realpath(path.resolve(String(allowedRoot)));
    if (!isPathInside(allowedReal, rootReal)) {
      throw new Error(`Target directory escapes allowed root: '${targetDir}'.`);
    }
  }

  const rootStat = await fs.stat(rootReal);
  if (!rootStat.isDirectory()) {
    throw new Error(`Target path is not a directory: '${targetDir}'.`);
  }

  const summary = {
    root: rootReal,
    baseUrl: normalizeBaseUrl(baseUrl),
    mode: apply ? "apply" : "dry-run",
    filesScanned: 0,
    filesMatched: 0,
    filesUpdated: 0,
    totalHits: 0,
    skipped: {
      dirs: 0,
      largeFiles: 0,
      binaryFiles: 0,
      escapingSymlinks: 0,
      unreadable: 0
    },
    byProvider: {
      google: 0,
      mapbox: 0,
      here: 0
    },
    files: []
  };

  const visitedDirs = new Set([rootReal]);

  async function walk(currentDir) {
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      summary.skipped.unreadable++;
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      let lstat;
      try {
        lstat = await fs.lstat(fullPath);
      } catch {
        summary.skipped.unreadable++;
        continue;
      }

      if (lstat.isSymbolicLink()) {
        let linkReal;
        try {
          linkReal = await fs.realpath(fullPath);
        } catch {
          summary.skipped.escapingSymlinks++;
          continue;
        }
        if (!isPathInside(rootReal, linkReal)) {
          summary.skipped.escapingSymlinks++;
          continue;
        }
        let targetStat;
        try {
          targetStat = await fs.stat(linkReal);
        } catch {
          summary.skipped.unreadable++;
          continue;
        }
        if (targetStat.isDirectory()) {
          if (SKIPPED_DIRS.has(entry.name) || visitedDirs.has(linkReal)) {
            summary.skipped.dirs++;
            continue;
          }
          visitedDirs.add(linkReal);
          await walk(linkReal);
        }
        // Never rewrite or traverse file symlinks in apply mode; skip symlinked files safely.
        continue;
      }

      if (lstat.isDirectory()) {
        if (SKIPPED_DIRS.has(entry.name)) {
          summary.skipped.dirs++;
          continue;
        }
        let dirReal;
        try {
          dirReal = await fs.realpath(fullPath);
        } catch {
          summary.skipped.unreadable++;
          continue;
        }
        if (!isPathInside(rootReal, dirReal)) {
          summary.skipped.escapingSymlinks++;
          continue;
        }
        if (visitedDirs.has(dirReal)) continue;
        visitedDirs.add(dirReal);
        await walk(dirReal);
        continue;
      }

      if (!lstat.isFile()) {
        continue;
      }

      if (lstat.size > maxFileBytes) {
        summary.skipped.largeFiles++;
        continue;
      }

      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) {
        summary.skipped.binaryFiles++;
        continue;
      }

      const readFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0);
      let rawBuf;
      let fileMode = 0o644;
      let fh = null;
      try {
        fh = await fs.open(fullPath, readFlags);
        const fhStat = await fh.stat();
        if (!fhStat.isFile()) {
          continue;
        }
        if (fhStat.size > maxFileBytes) {
          summary.skipped.largeFiles++;
          continue;
        }
        fileMode = fhStat.mode & 0o777;
        rawBuf = await fh.readFile();
        if (rawBuf.length > maxFileBytes) {
          summary.skipped.largeFiles++;
          continue;
        }
      } catch (err) {
        if (err?.code === "ELOOP") {
          summary.skipped.escapingSymlinks++;
        } else {
          summary.skipped.unreadable++;
        }
        continue;
      } finally {
        if (fh) {
          await fh.close().catch(() => {});
        }
      }

      if (isLikelyBinaryBuffer(rawBuf)) {
        summary.skipped.binaryFiles++;
        continue;
      }

      summary.filesScanned++;
      const text = rawBuf.toString("utf8");
      const { hits, updated, changed } = rewriteContent(text, rules);
      if (!changed || hits.length === 0) {
        continue;
      }

      const relPath = path.relative(rootReal, fullPath).split(path.sep).join("/");
      const diff = generateUnifiedDiff(relPath, text, updated);

      let applied = false;
      if (apply) {
        // Re-verify parent dir & target before atomic temp-file write + rename.
        const dirPath = path.dirname(fullPath);
        const dirReal = await fs.realpath(dirPath);
        if (!isPathInside(rootReal, dirReal)) {
          summary.skipped.escapingSymlinks++;
          continue;
        }
        const freshLstat = await fs.lstat(fullPath);
        if (!freshLstat.isFile() || freshLstat.isSymbolicLink()) {
          summary.skipped.escapingSymlinks++;
          continue;
        }
        const writeFlags =
          fsConstants.O_WRONLY |
          fsConstants.O_CREAT |
          fsConstants.O_EXCL |
          (fsConstants.O_NOFOLLOW || 0);
        const tmpPath = path.join(
          dirPath,
          `.exactplaces-migrate.${process.pid}.${crypto.randomBytes(12).toString("hex")}.tmp`
        );
        let tmpFh = null;
        try {
          tmpFh = await fs.open(tmpPath, writeFlags, fileMode);
          await tmpFh.writeFile(updated, "utf8");
          await tmpFh.chmod(fileMode);
          await tmpFh.close();
          tmpFh = null;
          await fs.rename(tmpPath, fullPath);
        } catch (err) {
          if (tmpFh) {
            await tmpFh.close().catch(() => {});
          }
          await fs.unlink(tmpPath).catch(() => {});
          throw err;
        }
        applied = true;
        summary.filesUpdated++;
      }

      summary.filesMatched++;
      summary.totalHits += hits.length;
      for (const hit of hits) {
        summary.byProvider[hit.provider] = (summary.byProvider[hit.provider] || 0) + 1;
      }

      summary.files.push({
        file: relPath,
        applied,
        hits,
        diff
      });
    }
  }

  await walk(rootReal);
  return summary;
}
