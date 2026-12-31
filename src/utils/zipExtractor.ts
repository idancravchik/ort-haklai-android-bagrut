import JSZip from 'jszip';
import type { ExtractedProject, ProjectFile } from '../types';

const IGNORED_DIRS = [
  'build/',
  '.gradle/',
  '.idea/',
  '.git/',
  'captures/',
  'node_modules/',
  'bin/',
  'obj/',
  '__macosx/',
  '.cxx/',
  '.kotlin/',
];

const BINARY_EXTS = [
  '.apk', '.aab', '.dex', '.class', '.jar', '.so', '.png', '.jpg', '.jpeg',
  '.webp', '.gif', '.svg', '.ico', '.mp3', '.mp4', '.wav', '.ogg', '.ttf',
  '.otf', '.woff', '.woff2', '.keystore', '.jks', '.zip', '.pdf', '.doc',
  '.docx', '.pro', '.hprof', '.db', '.sqlite', '.sqlite3', '.tflite', '.task',
  '.onnx', '.pb', '.pt', '.pth',
];

const KEEP_TEXT_REGEX =
  /(AndroidManifest\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|libs\.versions\.toml|\.csproj$|\.(?:java|kt|cs|py|xaml)$|\/res\/(?:layout|menu|navigation|xml|values)\/[^/]+\.xml$)/i;

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/AIza[0-9A-Za-z_-]{30,45}/g, '[REDACTED_GOOGLE_API_KEY]'],
  [/sk-[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]'],
  [/ghp_[0-9A-Za-z]{20,}/g, '[REDACTED_GITHUB_TOKEN]'],
  [/(password\s*[:=]\s*["'])([^"']{4,})(["'])/gi, '$1[REDACTED]$3'],
];

function redactSecrets(text: string): { sanitized: string; count: number } {
  let count = 0;
  let sanitized = text;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, (...args) => {
      count += 1;
      if (replacement.includes('$1')) {
        return `${args[1]}[REDACTED]${args[3]}`;
      }
      return replacement;
    });
  }
  return { sanitized, count };
}

function getCommonRootPrefix(paths: string[]): string {
  if (paths.length === 0) return '';
  const parts = paths.map((p) => p.split('/'));
  const first = parts[0][0];
  if (!first || parts.some((p) => p.length < 2 || p[0] !== first)) return '';
  return `${first}/`;
}

function priorityScore(path: string): number {
  if (/AndroidManifest\.xml$/i.test(path)) return 0;
  if (/build\.gradle|libs\.versions\.toml|\.csproj$/i.test(path)) return 1;
  if (/\.(java|kt|cs)$/i.test(path) && !/Test\.(java|kt|cs)$/i.test(path)) return 2;
  if (/\.py$/i.test(path)) return 3;
  if (/\/menu\//i.test(path)) return 4;
  if (/\/layout\//i.test(path)) return 5;
  if (/\/navigation\//i.test(path)) return 6;
  return 7;
}

export async function extractAndroidZip(
  file: File,
  onProgress?: (progress: { percent: number; label: string }) => void
): Promise<ExtractedProject> {
  if (!file.name.toLowerCase().endsWith('.zip')) {
    throw new Error('יש לבחור קובץ בפורמט ZIP בלבד (.zip).');
  }
  if (file.size > 85 * 1024 * 1024) {
    throw new Error('גודל קובץ ה-ZIP חורג מהמגבלה (85MB). מומלץ למחוק את תיקיית build לפני הדחיסה.');
  }

  onProgress?.({ percent: 15, label: 'קורא את ארכיון ה-ZIP בזיכרון המקומי…' });
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  const rawEntries = Object.values(zip.files).filter((entry) => !entry.dir);
  const rawNames = rawEntries
    .map((e) => e.name.replace(/\\/g, '/').replace(/^\/+/, ''))
    .filter((n) => n && !n.includes('..') && !n.toLowerCase().startsWith('__macosx/'));

  const commonPrefix = getCommonRootPrefix(rawNames);
  const files: ProjectFile[] = [];
  const assetList: string[] = [];
  let skippedCount = 0;
  let redactedSecretsCount = 0;
  let hasGoogleServicesJson = false;
  let totalBytesRead = 0;

  onProgress?.({ percent: 45, label: `מסנן ${rawEntries.length} קבצים (מדלג על build וקבצי מדיה)…` });

  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i];
    const normalized = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
      skippedCount += 1;
      continue;
    }

    const relPath = commonPrefix && normalized.startsWith(commonPrefix)
      ? normalized.slice(commonPrefix.length)
      : normalized;
    const lower = relPath.toLowerCase();

    // Detect google-services.json presence without uploading its keys
    if (lower.endsWith('google-services.json')) {
      hasGoogleServicesJson = true;
      assetList.push(relPath);
      skippedCount += 1;
      continue;
    }

    // Skip ignored build/cache dirs
    if (IGNORED_DIRS.some((dir) => lower.startsWith(dir) || lower.includes(`/${dir}`))) {
      skippedCount += 1;
      continue;
    }

    // Track notable assets (e.g. .tflite, .task, .csv, .onnx) without unpacking binaries
    if (/\.(tflite|task|onnx|csv)$/i.test(lower) || lower.includes('/assets/') || lower.includes('/res/raw/')) {
      assetList.push(relPath);
    }

    // Skip binary files
    if (BINARY_EXTS.some((ext) => lower.endsWith(ext))) {
      skippedCount += 1;
      continue;
    }

    // Skip unit test files to keep focus on app code
    if (/(?:^|\/)(?:androidTest|test)\//i.test(relPath)) {
      skippedCount += 1;
      continue;
    }

    if (!KEEP_TEXT_REGEX.test(`/${relPath}`)) {
      skippedCount += 1;
      continue;
    }

    const text = await entry.async('string');
    if (text.length > 200_000) {
      skippedCount += 1;
      continue;
    }
    const { sanitized, count } = redactSecrets(text);
    redactedSecretsCount += count;
    totalBytesRead += sanitized.length;

    files.push({
      path: relPath,
      content: sanitized,
    });
  }

  onProgress?.({ percent: 85, label: 'מכין את הקוד לניתוח מחוון וליצירת שאלות…' });

  files.sort((a, b) => priorityScore(a.path) - priorityScore(b.path) || a.path.localeCompare(b.path));

  // Cap payload sent over API while preserving full files locally in React memory
  const MAX_PAYLOAD_CHARS = 140_000;
  const MAX_PAYLOAD_FILE_CHARS = 20_000;
  const payloadFiles: ProjectFile[] = [];
  let usedChars = 0;

  for (const f of files) {
    const content = f.content.slice(0, MAX_PAYLOAD_FILE_CHARS);
    if (usedChars + content.length > MAX_PAYLOAD_CHARS && payloadFiles.length >= 12) continue;
    payloadFiles.push({ path: f.path, content });
    usedChars += content.length;
    if (payloadFiles.length >= 110) break;
  }

  const projectName =
    file.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim() ||
    (commonPrefix ? commonPrefix.replace(/\/$/, '') : 'פרויקט אנדרואיד');

  const isLikelyAndroidProject = files.some(
    (f) =>
      /AndroidManifest\.xml$/i.test(f.path) ||
      /build\.gradle/i.test(f.path) ||
      /\.csproj$/i.test(f.path) ||
      /\.(java|kt|cs)$/i.test(f.path)
  );

  onProgress?.({ percent: 100, label: 'הפרויקט נקרא בהצלחה בזיכרון המקומי.' });

  return {
    projectName,
    files,
    payloadFiles,
    assetList: [...new Set(assetList)].slice(0, 100),
    skippedCount,
    redactedSecretsCount,
    hasGoogleServicesJson,
    totalBytesRead,
    isLikelyAndroidProject,
  };
}
