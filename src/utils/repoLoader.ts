import type { ExtractedProject, ProjectFile } from '../types';
import {
  MAX_FILE_CHARS,
  classifyProjectPath,
  finalizeExtractedProject,
  getCommonRootPrefix,
  isAndroidSourcePath,
  priorityScore,
  redactSecrets,
} from './projectFilter';
import { extractAndroidZip } from './zipExtractor';

const MAX_REPO_FILES = 120;
const DOWNLOAD_CONCURRENCY = 6;

type ProgressCallback = (progress: { percent: number; label: string }) => void;

type ParsedRepoInput =
  | {
      kind: 'github';
      owner: string;
      repo: string;
      branch?: string;
      subPath?: string;
    }
  | {
      kind: 'gitlab';
      projectPath: string;
      repoName: string;
      branch?: string;
      subPath?: string;
    }
  | {
      kind: 'zip-url';
      url: string;
      fileName: string;
    };

function encodePathSegments(filePath: string): string {
  return filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function cleanRepoSegment(segment: string): string {
  return decodeURIComponent(segment).replace(/\.git$/i, '').trim();
}

function safeFileNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const base = parsed.pathname.split('/').filter(Boolean).pop() || 'project.zip';
    return base.toLowerCase().endsWith('.zip') ? base : `${base}.zip`;
  } catch {
    return 'project.zip';
  }
}

export function parsePublicRepoInput(rawInput: string): ParsedRepoInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('יש להזין כתובת או דומיין של ריפוזיטורי ציבורי (למשל github.com/owner/repo).');
  }

  // Strip trailing query/hash after checking URL structure
  if (/^https?:\/\/[^/]+\/.+\.zip(?:[?#].*)?$/i.test(trimmed)) {
    return {
      kind: 'zip-url',
      url: trimmed,
      fileName: safeFileNameFromUrl(trimmed),
    };
  }

  // Support shorthand owner/repo (when first segment contains no dot, so it's not a domain)
  const shorthandMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(trimmed);
  if (shorthandMatch && !shorthandMatch[1].includes('.')) {
    return {
      kind: 'github',
      owner: shorthandMatch[1],
      repo: shorthandMatch[2],
    };
  }

  // Reject non-http(s) explicit schemes
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    throw new Error('נתמכות רק כתובות HTTPS ציבוריות של GitHub, GitLab או קובץ ZIP ישיר.');
  }

  const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(normalizedUrl);
  } catch {
    throw new Error('הכתובת שהוזנה אינה תקינה. דוגמה: github.com/username/android-project');
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const segments = url.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (url.pathname.toLowerCase().endsWith('.zip')) {
    return {
      kind: 'zip-url',
      url: url.toString(),
      fileName: safeFileNameFromUrl(url.toString()),
    };
  }

  if (host === 'github.com') {
    if (segments.length < 2) {
      throw new Error('יש לכלול גם שם משתמש וגם שם ריפוזיטורי ב-GitHub (למשל github.com/owner/repo).');
    }
    const owner = cleanRepoSegment(segments[0]);
    const repo = cleanRepoSegment(segments[1]);
    if (!owner || !repo) {
      throw new Error('שם המשתמש או שם הריפוזיטורי ב-GitHub אינו תקין.');
    }

    let branch: string | undefined;
    let subPath: string | undefined;

    if ((segments[2] === 'tree' || segments[2] === 'blob') && segments[3]) {
      branch = decodeURIComponent(segments[3]);
      if (segments[2] === 'tree' && segments.length > 4) {
        subPath = segments.slice(4).map((s) => decodeURIComponent(s)).join('/');
      } else if (segments[2] === 'blob' && segments.length > 5) {
        subPath = segments.slice(4, -1).map((s) => decodeURIComponent(s)).join('/');
      }
    }

    return { kind: 'github', owner, repo, branch, subPath };
  }

  if (host === 'gitlab.com') {
    const markerIndex = segments.indexOf('-');
    const projectSegments = markerIndex >= 0 ? segments.slice(0, markerIndex) : segments;
    if (projectSegments.length < 2) {
      throw new Error('יש לכלול קבוצה/משתמש ושם פרויקט ב-GitLab (למשל gitlab.com/group/project).');
    }
    const decodedProjectSegments = projectSegments.map(cleanRepoSegment).filter(Boolean);
    const projectPath = decodedProjectSegments.join('/');
    const repoName = decodedProjectSegments[decodedProjectSegments.length - 1];

    let branch: string | undefined;
    let subPath: string | undefined;
    if (markerIndex >= 0 && segments[markerIndex + 1] === 'tree' && segments[markerIndex + 2]) {
      branch = decodeURIComponent(segments[markerIndex + 2]);
      if (segments.length > markerIndex + 3) {
        subPath = segments
          .slice(markerIndex + 3)
          .map((s) => decodeURIComponent(s))
          .join('/');
      }
    }

    return { kind: 'gitlab', projectPath, repoName, branch, subPath };
  }

  throw new Error(
    'כרגע נתמכים ריפוזיטורים ציבוריים ב-GitHub, ב-GitLab או קישור ישיר לקובץ ZIP. דוגמה: github.com/username/android-project'
  );
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current], current);
    }
  });

  await Promise.all(runners);
  return results;
}

interface CandidateFile {
  fetchPath: string;
  relPath: string;
  size?: number;
}

function prepareCandidates(
  entries: Array<{ path: string; size?: number }>,
  subPath?: string
): {
  candidates: CandidateFile[];
  assetList: string[];
  hasGoogleServicesJson: boolean;
  skippedCount: number;
} {
  const normalizedSubPath = subPath
    ? `${subPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')}/`
    : '';

  const scopedEntries = entries
    .map((e) => ({
      fetchPath: e.path.replace(/\\/g, '/').replace(/^\/+/, ''),
      size: e.size,
    }))
    .filter((e) => {
      if (!e.fetchPath || e.fetchPath.includes('..') || e.fetchPath.includes('\0')) return false;
      if (normalizedSubPath && !e.fetchPath.startsWith(normalizedSubPath)) return false;
      return true;
    });

  const strippedPaths = scopedEntries.map((e) =>
    normalizedSubPath ? e.fetchPath.slice(normalizedSubPath.length) : e.fetchPath
  );
  const commonPrefix = normalizedSubPath ? '' : getCommonRootPrefix(strippedPaths);

  const assetList: string[] = [];
  const allCandidates: CandidateFile[] = [];
  let hasGoogleServicesJson = false;
  let skippedCount = 0;

  for (const entry of scopedEntries) {
    const afterSub = normalizedSubPath
      ? entry.fetchPath.slice(normalizedSubPath.length)
      : entry.fetchPath;
    const relPath =
      commonPrefix && afterSub.startsWith(commonPrefix)
        ? afterSub.slice(commonPrefix.length)
        : afterSub;

    if (!relPath) {
      skippedCount += 1;
      continue;
    }

    const classification = classifyProjectPath(relPath);
    if (classification.isAssetHighlight) {
      assetList.push(relPath);
    }

    if (classification.action === 'google-services') {
      hasGoogleServicesJson = true;
      skippedCount += 1;
      continue;
    }

    if (classification.action === 'ignore') {
      skippedCount += 1;
      continue;
    }

    if (typeof entry.size === 'number' && entry.size > MAX_FILE_CHARS) {
      skippedCount += 1;
      continue;
    }

    allCandidates.push({
      fetchPath: entry.fetchPath,
      relPath,
      size: entry.size,
    });
  }

  // Prioritize manifests, gradle, source files, menus, and layouts before capping
  allCandidates.sort(
    (a, b) => priorityScore(a.relPath) - priorityScore(b.relPath) || a.relPath.localeCompare(b.relPath)
  );

  const candidates = allCandidates.slice(0, MAX_REPO_FILES);
  skippedCount += Math.max(0, allCandidates.length - candidates.length);

  return { candidates, assetList, hasGoogleServicesJson, skippedCount };
}

async function loadGitHubRepo(
  parsed: Extract<ParsedRepoInput, { kind: 'github' }>,
  onProgress?: ProgressCallback
): Promise<ExtractedProject> {
  const { owner, repo, branch, subPath } = parsed;
  const rawRef = branch || 'HEAD';
  const sourceUrl = `https://github.com/${owner}/${repo}${
    branch ? `/tree/${branch}${subPath ? `/${subPath}` : ''}` : ''
  }`;
  const sourceLabel = `${owner}/${repo}`;

  onProgress?.({ percent: 15, label: `קורא את עץ הקבצים של ${sourceLabel} ב-GitHub…` });

  // Single simple GET without custom headers so no CORS preflight is needed
  const treeUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}/git/trees/${encodeURIComponent(rawRef)}?recursive=1`;

  let treeRes: Response;
  try {
    treeRes = await fetch(treeUrl);
  } catch {
    throw new Error(
      'לא ניתן היה להתחבר ל-GitHub מהדפדפן. בדקו את חיבור האינטרנט או הורידו את הריפו כ-ZIP והעלו באפשרות 1.'
    );
  }

  if (treeRes.status === 404 || treeRes.status === 409) {
    throw new Error(
      `הריפוזיטורי "${sourceLabel}" לא נמצא, ריק או פרטי. ודאו שהכתובת נכונה ושהריפו ציבורי (Public).`
    );
  }

  if (treeRes.status === 403) {
    const remaining = treeRes.headers.get('x-ratelimit-remaining');
    const bodyText = await treeRes.text().catch(() => '');
    if (remaining === '0' || /rate limit/i.test(bodyText)) {
      throw new Error(
        'הגעתם למגבלת הקריאות הזמנית של GitHub ברשת זו. אפשר להוריד מהריפו קובץ ZIP דרך Code → Download ZIP ולהעלות אותו באפשרות 1.'
      );
    }
    throw new Error(
      'GitHub חסם את הגישה לריפוזיטורי הזה. ודאו שהוא ציבורי או העלו אותו כקובץ ZIP באפשרות 1.'
    );
  }

  if (!treeRes.ok) {
    throw new Error(`שגיאה בטעינת הריפוזיטורי מ-GitHub (קוד ${treeRes.status}).`);
  }

  const treeData = (await treeRes.json()) as {
    tree?: Array<{ path?: string; type?: string; size?: number }>;
  };

  const blobs = (treeData.tree || [])
    .filter((item) => item.type === 'blob' && typeof item.path === 'string')
    .map((item) => ({ path: item.path as string, size: item.size }));

  const { candidates, assetList, hasGoogleServicesJson, skippedCount } = prepareCandidates(
    blobs,
    subPath
  );

  if (candidates.length === 0 || !candidates.some((c) => isAndroidSourcePath(c.relPath))) {
    throw new Error(
      'לא נמצאו קבצי פרויקט אנדרואיד תקינים בריפוזיטורי הזה (AndroidManifest.xml, Gradle, Java/Kotlin/C#).'
    );
  }

  onProgress?.({
    percent: 35,
    label: `נמצאו ${candidates.length} קבצי קוד רלוונטיים — מוריד בזיכרון המקומי…`,
  });

  // Always use branch or HEAD with raw.githubusercontent.com (never treeData.sha)
  let completed = 0;
  let redactedSecretsCount = 0;
  let totalBytesRead = 0;
  let failedDownloads = 0;
  const files: ProjectFile[] = [];

  await runWithConcurrency(candidates, DOWNLOAD_CONCURRENCY, async (candidate) => {
    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(
      owner
    )}/${encodeURIComponent(repo)}/${encodeURIComponent(rawRef)}/${encodePathSegments(
      candidate.fetchPath
    )}`;
    try {
      const res = await fetch(rawUrl);
      if (!res.ok) {
        failedDownloads += 1;
        return;
      }
      const text = await res.text();
      if (text.length <= MAX_FILE_CHARS) {
        const { sanitized, count } = redactSecrets(text);
        redactedSecretsCount += count;
        totalBytesRead += sanitized.length;
        files.push({ path: candidate.relPath, content: sanitized });
      }
    } catch {
      failedDownloads += 1;
    } finally {
      completed += 1;
      const percent = Math.round(35 + (completed / candidates.length) * 55);
      onProgress?.({
        percent,
        label: `מוריד קובץ ${completed} מתוך ${candidates.length} מ-GitHub…`,
      });
    }
  });

  if (files.length === 0) {
    throw new Error(
      'לא הצלחנו להוריד את קבצי הקוד מ-GitHub. ניתן להוריד את הפרויקט כ-ZIP (Code → Download ZIP) ולהעלות באפשרות 1.'
    );
  }

  const projectName = subPath
    ? `${repo} (${subPath.split('/').pop() || subPath})`.replace(/[_-]+/g, ' ').trim()
    : repo.replace(/[_-]+/g, ' ').trim() || sourceLabel;

  const result = finalizeExtractedProject({
    projectName,
    files,
    assetList,
    skippedCount: skippedCount + failedDownloads,
    redactedSecretsCount,
    hasGoogleServicesJson,
    totalBytesRead,
    sourceType: 'repo',
    sourceLabel,
    sourceUrl,
  });

  onProgress?.({ percent: 100, label: 'הפרויקט נטען מהריפו בהצלחה בזיכרון המקומי.' });
  return result;
}

async function loadGitLabRepo(
  parsed: Extract<ParsedRepoInput, { kind: 'gitlab' }>,
  onProgress?: ProgressCallback
): Promise<ExtractedProject> {
  const { projectPath, repoName, subPath } = parsed;
  const encodedProject = encodeURIComponent(projectPath);

  onProgress?.({ percent: 15, label: `קורא את פרטי הפרויקט ${projectPath} מ-GitLab…` });

  let branch = parsed.branch;
  if (!branch) {
    let infoRes: Response;
    try {
      infoRes = await fetch(`https://gitlab.com/api/v4/projects/${encodedProject}`);
    } catch {
      throw new Error(
        'לא ניתן היה להתחבר ל-GitLab מהדפדפן. אפשר להוריד את הפרויקט כ-ZIP ולהעלות באפשרות 1.'
      );
    }
    if (infoRes.status === 404) {
      throw new Error(
        `הפרויקט "${projectPath}" לא נמצא או שהוא פרטי ב-GitLab. ודאו שהקישור תקין ושהריפו ציבורי.`
      );
    }
    if (!infoRes.ok) {
      throw new Error(`שגיאה בקריאת הריפוזיטורי מ-GitLab (קוד ${infoRes.status}).`);
    }
    const infoData = (await infoRes.json()) as { default_branch?: string };
    branch = infoData.default_branch || 'main';
  }

  const sourceUrl = `https://gitlab.com/${projectPath}${
    parsed.branch ? `/-/tree/${parsed.branch}${subPath ? `/${subPath}` : ''}` : ''
  }`;

  onProgress?.({ percent: 25, label: `קורא את עץ הקבצים של ${projectPath} ב-GitLab…` });

  const blobs: Array<{ path: string; size?: number }> = [];
  for (let page = 1; page <= 5; page++) {
    const treeUrl = `https://gitlab.com/api/v4/projects/${encodedProject}/repository/tree?recursive=true&per_page=100&page=${page}&ref=${encodeURIComponent(
      branch
    )}`;
    const treeRes = await fetch(treeUrl);
    if (treeRes.status === 404) {
      throw new Error(
        `הפרויקט "${projectPath}" או הענף "${branch}" לא נמצאו ב-GitLab.`
      );
    }
    if (!treeRes.ok) {
      throw new Error(`שגיאה בטעינת עץ הקבצים מ-GitLab (קוד ${treeRes.status}).`);
    }
    const pageItems = (await treeRes.json()) as Array<{ path?: string; type?: string }>;
    if (!Array.isArray(pageItems) || pageItems.length === 0) break;

    for (const item of pageItems) {
      if (item.type === 'blob' && typeof item.path === 'string') {
        blobs.push({ path: item.path });
      }
    }
    if (pageItems.length < 100) break;
  }

  const { candidates, assetList, hasGoogleServicesJson, skippedCount } = prepareCandidates(
    blobs,
    subPath
  );

  if (candidates.length === 0 || !candidates.some((c) => isAndroidSourcePath(c.relPath))) {
    throw new Error(
      'לא נמצאו קבצי פרויקט אנדרואיד תקינים בריפוזיטורי GitLab הזה (AndroidManifest.xml, Gradle, Java/Kotlin/C#).'
    );
  }

  onProgress?.({
    percent: 40,
    label: `נמצאו ${candidates.length} קבצי קוד רלוונטיים — מוריד בזיכרון המקומי…`,
  });

  let completed = 0;
  let redactedSecretsCount = 0;
  let totalBytesRead = 0;
  let failedDownloads = 0;
  const files: ProjectFile[] = [];

  await runWithConcurrency(candidates, DOWNLOAD_CONCURRENCY, async (candidate) => {
    const rawUrl = `https://gitlab.com/api/v4/projects/${encodedProject}/repository/files/${encodeURIComponent(
      candidate.fetchPath
    )}/raw?ref=${encodeURIComponent(branch as string)}`;
    try {
      const res = await fetch(rawUrl);
      if (!res.ok) {
        failedDownloads += 1;
        return;
      }
      const text = await res.text();
      if (text.length <= MAX_FILE_CHARS) {
        const { sanitized, count } = redactSecrets(text);
        redactedSecretsCount += count;
        totalBytesRead += sanitized.length;
        files.push({ path: candidate.relPath, content: sanitized });
      }
    } catch {
      failedDownloads += 1;
    } finally {
      completed += 1;
      const percent = Math.round(40 + (completed / candidates.length) * 50);
      onProgress?.({
        percent,
        label: `מוריד קובץ ${completed} מתוך ${candidates.length} מ-GitLab…`,
      });
    }
  });

  if (files.length === 0) {
    throw new Error(
      'לא הצלחנו להוריד את קבצי הקוד מ-GitLab. ניתן להוריד את הפרויקט כ-ZIP ולהעלות באפשרות 1.'
    );
  }

  const projectName = subPath
    ? `${repoName} (${subPath.split('/').pop() || subPath})`.replace(/[_-]+/g, ' ').trim()
    : repoName.replace(/[_-]+/g, ' ').trim() || projectPath;

  const result = finalizeExtractedProject({
    projectName,
    files,
    assetList,
    skippedCount: skippedCount + failedDownloads,
    redactedSecretsCount,
    hasGoogleServicesJson,
    totalBytesRead,
    sourceType: 'repo',
    sourceLabel: projectPath,
    sourceUrl,
  });

  onProgress?.({ percent: 100, label: 'הפרויקט נטען מ-GitLab בהצלחה בזיכרון המקומי.' });
  return result;
}

export async function loadPublicAndroidRepo(
  rawInput: string,
  onProgress?: ProgressCallback
): Promise<ExtractedProject> {
  const parsed = parsePublicRepoInput(rawInput);

  if (parsed.kind === 'zip-url') {
    onProgress?.({ percent: 15, label: 'מוריד את קובץ ה-ZIP מהקישור הציבורי…' });
    let res: Response;
    try {
      res = await fetch(parsed.url);
    } catch {
      throw new Error(
        'השרת של הקישור חוסם הורדה ישירה מהדפדפן (CORS). הורידו את קובץ ה-ZIP למחשב והעלו באפשרות 1.'
      );
    }
    if (!res.ok) {
      throw new Error(`לא ניתן היה להוריד את קובץ ה-ZIP מהקישור (קוד ${res.status}).`);
    }
    const blob = await res.blob();
    const file = new File([blob], parsed.fileName, { type: 'application/zip' });
    const extracted = await extractAndroidZip(file, onProgress);
    return {
      ...extracted,
      sourceType: 'repo',
      sourceLabel: parsed.fileName,
      sourceUrl: parsed.url,
    };
  }

  if (parsed.kind === 'github') {
    return loadGitHubRepo(parsed, onProgress);
  }

  return loadGitLabRepo(parsed, onProgress);
}
