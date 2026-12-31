import JSZip from 'jszip';
import type { ExtractedProject, ProjectFile } from '../types';
import {
  MAX_FILE_CHARS,
  classifyProjectPath,
  finalizeExtractedProject,
  getCommonRootPrefix,
  redactSecrets,
} from './projectFilter';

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

    const relPath =
      commonPrefix && normalized.startsWith(commonPrefix)
        ? normalized.slice(commonPrefix.length)
        : normalized;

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

    const text = await entry.async('string');
    if (text.length > MAX_FILE_CHARS) {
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

  const projectName =
    file.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim() ||
    (commonPrefix ? commonPrefix.replace(/\/$/, '') : 'פרויקט אנדרואיד');

  const result = finalizeExtractedProject({
    projectName,
    files,
    assetList,
    skippedCount,
    redactedSecretsCount,
    hasGoogleServicesJson,
    totalBytesRead,
    sourceType: 'zip',
  });

  onProgress?.({ percent: 100, label: 'הפרויקט נקרא בהצלחה בזיכרון המקומי.' });

  return result;
}
