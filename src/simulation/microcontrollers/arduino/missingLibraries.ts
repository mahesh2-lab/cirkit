import {
  BUNDLED_ARDUINO_LIBRARY_NAMES,
  COMMON_ARDUINO_LIBRARIES,
  ESP32_ARDUINO_LIBRARY_NAMES,
  ESP32_ONLY_ARDUINO_LIBRARIES,
  type ArduinoLibraryEntry,
} from './libraries';
import type { CompilerDiagnostic } from './compiler/CompilerDiagnostics';

export interface LibrarySearchCandidate {
  name: string;
  include: string;
  description: string;
  author?: string;
  version?: string;
  website?: string;
  source: 'bundled' | 'catalog' | 'index';
  preinstalled: boolean;
}

const MISSING_HEADER_RE =
  /(?:fatal error:\s*)?([A-Za-z0-9_./-]+\.(?:h|hpp))\s*:\s*No such file or directory/gi;

const LIBRARY_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$/;

/**
 * Extracts unique missing C/C++ header filenames reported by GCC/arduino-cli.
 */
export function detectMissingHeaders(
  diagnostics: readonly Pick<CompilerDiagnostic, 'message' | 'raw'>[] = [],
  stderr = ''
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();

  const scan = (text: string) => {
    MISSING_HEADER_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = MISSING_HEADER_RE.exec(text)) !== null) {
      const header = match[1]?.trim();
      if (!header) continue;
      const base = header.split('/').pop() ?? header;
      const key = base.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(base);
    }
  };

  for (const diag of diagnostics) {
    scan(diag.message);
    if (diag.raw) scan(diag.raw);
  }
  if (stderr) scan(stderr);

  return found;
}

export function isValidLibraryName(raw: string): boolean {
  const trimmed = raw.trim();
  return LIBRARY_NAME_RE.test(trimmed) && !trimmed.includes('..');
}

/**
 * Returns whether a library is already bundled/preinstalled for the given board.
 */
export function isLibraryPreinstalled(name: string, boardId?: string): boolean {
  const key = name.trim().toLowerCase();
  if (BUNDLED_ARDUINO_LIBRARY_NAMES.has(key)) return true;
  if (boardId === 'esp32-devkit-v1' && ESP32_ARDUINO_LIBRARY_NAMES.has(key)) return true;
  return false;
}

function getCatalogForBoard(boardId?: string): readonly ArduinoLibraryEntry[] {
  return boardId === 'esp32-devkit-v1'
    ? [...COMMON_ARDUINO_LIBRARIES, ...ESP32_ONLY_ARDUINO_LIBRARIES]
    : COMMON_ARDUINO_LIBRARIES;
}

function toCandidate(entry: ArduinoLibraryEntry, boardId?: string): LibrarySearchCandidate {
  const preinstalled = Boolean(entry.bundled) || isLibraryPreinstalled(entry.name, boardId);
  return {
    name: entry.name,
    include: entry.include,
    description: entry.description,
    source: entry.bundled ? 'bundled' : 'catalog',
    preinstalled,
  };
}

/**
 * Matches a search query or missing header filename (e.g. "Adafruit_SSD1306.h")
 * against the built-in catalog.
 */
export function matchCatalogLibraries(
  query: string,
  boardId?: string
): LibrarySearchCandidate[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const lower = trimmed.toLowerCase();
  const stem = lower
    .replace(/\.(h|hpp)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  const catalog = getCatalogForBoard(boardId);
  const exact: LibrarySearchCandidate[] = [];
  const partial: LibrarySearchCandidate[] = [];

  for (const entry of catalog) {
    const includeLower = entry.include.toLowerCase();
    const nameLower = entry.name.toLowerCase();
    const nameNorm = nameLower.replace(/[_-]+/g, ' ');
    const includeStem = includeLower.replace(/\.(h|hpp)$/i, '').replace(/[_-]+/g, ' ');

    if (includeLower === lower || nameLower === lower || includeStem === stem || nameNorm === stem) {
      exact.push(toCandidate(entry, boardId));
    } else if (
      nameLower.includes(lower) ||
      includeLower.includes(lower) ||
      (stem.length >= 2 && (nameNorm.includes(stem) || includeStem.includes(stem))) ||
      entry.description.toLowerCase().includes(lower)
    ) {
      partial.push(toCandidate(entry, boardId));
    }
  }

  return [...exact, ...partial];
}

export const ALLOWED_LIBRARY_HOSTS = new Set([
  'github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'raw.githubusercontent.com',
  'downloads.arduino.cc',
]);

function isDisallowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host === '::' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    // Block integer/hex IP encodings (e.g. 2130706433, 0x7f000001)
    /^(?:\d+|0x[0-9a-f]+)$/i.test(host)
  ) {
    return true;
  }
  // Block IPv6 private, link-local, multicast, and IPv4-mapped literals.
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('ff') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    ) {
      return true;
    }
  }
  return false;
}

export interface ValidatedLibraryUrl {
  ok: true;
  url: string;
  kind: 'zip' | 'github';
  /** Derived display name if not specified by the user. */
  suggestedName: string;
}

export interface InvalidLibraryUrl {
  ok: false;
  error: string;
}

/**
 * Validates a user-supplied library URL. Accepts HTTPS direct `.zip` archives
 * or HTTPS GitHub repository links (`https://github.com/<owner>/<repo>`).
 */
export function validateLibraryInstallUrl(raw: string): ValidatedLibraryUrl | InvalidLibraryUrl {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a library URL (.zip archive or GitHub repository link).' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid HTTPS URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS library URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Library URLs must not contain credentials.' };
  }
  if (isDisallowedHost(parsed.hostname)) {
    return { ok: false, error: 'Private or local network URLs are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_LIBRARY_HOSTS.has(host)) {
    return {
      ok: false,
      error: 'Only approved library hosts (GitHub and downloads.arduino.cc) are allowed.',
    };
  }
  const pathname = parsed.pathname.replace(/\/+$/, '');

  // GitHub repository URL -> convert to zip archive URL? Keep canonical form and resolve on server.
  const ghMatch =
    host === 'github.com'
      ? pathname.match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/)
      : null;
  if (ghMatch) {
    const [, owner, repo] = ghMatch;
    return {
      ok: true,
      url: `https://github.com/${owner}/${repo}`,
      kind: 'github',
      suggestedName: repo.replace(/[_-]+/g, ' ').trim(),
    };
  }

  // GitHub archive/release zip or any direct https://.../*.zip URL
  if (/\.zip$/i.test(pathname)) {
    const filename = pathname.split('/').pop() ?? 'library.zip';
    const suggestedName = filename
      .replace(/\.zip$/i, '')
      .replace(/[-_](?:v?\d+(?:\.\d+)*|main|master)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Custom Library';
    return {
      ok: true,
      url: parsed.href,
      kind: 'zip',
      suggestedName,
    };
  }

  return {
    ok: false,
    error: 'Use an HTTPS GitHub repository link (https://github.com/owner/repo) or a direct .zip archive URL.',
  };
}
