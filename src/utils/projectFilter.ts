import type { ExtractedProject, ProjectFile } from '../types';

export const MAX_FILE_CHARS = 200_000;
export const MAX_PAYLOAD_CHARS = 140_000;
export const MAX_PAYLOAD_FILE_CHARS = 20_000;
export const MAX_PAYLOAD_FILES = 110;

export const IGNORED_DIRS = [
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

export const BINARY_EXTS = [
  '.apk', '.aab', '.dex', '.class', '.jar', '.so', '.png', '.jpg', '.jpeg',
  '.webp', '.gif', '.svg', '.ico', '.mp3', '.mp4', '.wav', '.ogg', '.ttf',
  '.otf', '.woff', '.woff2', '.keystore', '.jks', '.zip', '.pdf', '.doc',
  '.docx', '.pro', '.hprof', '.db', '.sqlite', '.sqlite3', '.tflite', '.task',
  '.onnx', '.pb', '.pt', '.pth',
];

export const KEEP_TEXT_REGEX =
  /(AndroidManifest\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|libs\.versions\.toml|\.csproj$|\.(?:java|kt|cs|py|xaml)$|\/res\/(?:layout|menu|navigation|xml|values)\/[^/]+\.xml$)/i;

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/AIza[0-9A-Za-z_-]{30,45}/g, '[REDACTED_GOOGLE_API_KEY]'],
  [/sk-[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]'],
  [/ghp_[0-9A-Za-z]{20,}/g, '[REDACTED_GITHUB_TOKEN]'],
  [/(password\s*[:=]\s*["'])([^"']{4,})(["'])/gi, '$1[REDACTED]$3'],
];

export function redactSecrets(text: string): { sanitized: string; count: number } {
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

export function getCommonRootPrefix(paths: string[]): string {
  if (paths.length === 0) return '';
  const parts = paths.map((p) => p.split('/'));
  const first = parts[0][0];
  if (!first || parts.some((p) => p.length < 2 || p[0] !== first)) return '';
  return `${first}/`;
}

export function priorityScore(path: string): number {
  if (/AndroidManifest\.xml$/i.test(path)) return 0;
  if (/build\.gradle|libs\.versions\.toml|\.csproj$/i.test(path)) return 1;
  if (/\.(java|kt|cs)$/i.test(path) && !/Test\.(java|kt|cs)$/i.test(path)) return 2;
  if (/\.py$/i.test(path)) return 3;
  if (/\/menu\//i.test(path)) return 4;
  if (/\/layout\//i.test(path)) return 5;
  if (/\/navigation\//i.test(path)) return 6;
  return 7;
}

export function classifyProjectPath(relPath: string): {
  action: 'google-services' | 'ignore' | 'keep';
  isAssetHighlight: boolean;
} {
  const lower = relPath.toLowerCase();

  // Detect google-services.json presence without loading its keys
  if (lower.endsWith('google-services.json')) {
    return { action: 'google-services', isAssetHighlight: true };
  }

  // Skip ignored build/cache dirs
  if (IGNORED_DIRS.some((dir) => lower.startsWith(dir) || lower.includes(`/${dir}`))) {
    return { action: 'ignore', isAssetHighlight: false };
  }

  // Track notable assets (e.g. .tflite, .task, .onnx, .csv) without unpacking binaries
  const isAssetHighlight =
    /\.(tflite|task|onnx|csv)$/i.test(lower) ||
    lower.includes('/assets/') ||
    lower.includes('/res/raw/');

  // Skip binary files
  if (BINARY_EXTS.some((ext) => lower.endsWith(ext))) {
    return { action: 'ignore', isAssetHighlight };
  }

  // Skip unit test files to keep focus on app code
  if (/(?:^|\/)(?:androidTest|test)\//i.test(relPath)) {
    return { action: 'ignore', isAssetHighlight };
  }

  if (!KEEP_TEXT_REGEX.test(`/${relPath}`)) {
    return { action: 'ignore', isAssetHighlight };
  }

  return { action: 'keep', isAssetHighlight };
}

export function isAndroidSourcePath(path: string): boolean {
  return (
    /AndroidManifest\.xml$/i.test(path) ||
    /build\.gradle/i.test(path) ||
    /\.csproj$/i.test(path) ||
    /\.(java|kt|cs)$/i.test(path)
  );
}

export function finalizeExtractedProject(params: {
  projectName: string;
  files: ProjectFile[];
  assetList: string[];
  skippedCount: number;
  redactedSecretsCount: number;
  hasGoogleServicesJson: boolean;
  totalBytesRead: number;
  sourceType: 'zip' | 'repo';
  sourceLabel?: string;
  sourceUrl?: string;
}): ExtractedProject {
  const sortedFiles = [...params.files].sort(
    (a, b) => priorityScore(a.path) - priorityScore(b.path) || a.path.localeCompare(b.path)
  );

  // Cap payload sent over API while preserving full files locally in React memory
  const payloadFiles: ProjectFile[] = [];
  let usedChars = 0;

  for (const f of sortedFiles) {
    const content = f.content.slice(0, MAX_PAYLOAD_FILE_CHARS);
    if (usedChars + content.length > MAX_PAYLOAD_CHARS && payloadFiles.length >= 12) continue;
    payloadFiles.push({ path: f.path, content });
    usedChars += content.length;
    if (payloadFiles.length >= MAX_PAYLOAD_FILES) break;
  }

  const isLikelyAndroidProject = sortedFiles.some((f) => isAndroidSourcePath(f.path));

  return {
    projectName: params.projectName,
    files: sortedFiles,
    payloadFiles,
    assetList: [...new Set(params.assetList)].slice(0, 100),
    skippedCount: params.skippedCount,
    redactedSecretsCount: params.redactedSecretsCount,
    hasGoogleServicesJson: params.hasGoogleServicesJson,
    totalBytesRead: params.totalBytesRead,
    isLikelyAndroidProject,
    sourceType: params.sourceType,
    sourceLabel: params.sourceLabel,
    sourceUrl: params.sourceUrl,
  };
}
