import {
  analyzeProjectStatic,
  buildDeterministicQuizFallback,
  buildDeterministicRubricFallback,
} from '../../lib/staticAnalyzer.js';
import type {
  AnswerGrade,
  ExtractedProject,
  QuizApiResponse,
  RubricApiResponse,
} from '../types';

/**
 * Safely fetches JSON from our backend API; throws an explicit Error if
 * HTTP status is non-OK or the response is not JSON (e.g. sandbox proxy 403).
 */
export async function safeFetchJson<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok) {
    if (contentType.includes('application/json')) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error || `API status ${res.status}`);
    }
    throw new Error(`API unreachable (${res.status})`);
  }
  if (!contentType.includes('application/json')) {
    throw new Error('Non-JSON response from server');
  }
  return (await res.json()) as T;
}

export function runLocalRubricAnalysis(project: ExtractedProject): RubricApiResponse {
  const staticSummary = analyzeProjectStatic(
    project.payloadFiles,
    project.assetList,
    project.projectName
  );
  const report = buildDeterministicRubricFallback(staticSummary);
  return {
    staticSummary,
    report,
    aiMode: 'static-fallback',
    warning:
      'מוצג ניתוח מחוון מובנה ומלא ישירות בדפדפן (ללא שמירת נתונים). להפעלת ניתוח AI עומק בזמן אמת ניתן לפרוס לשרת או להזין מפתח Gemini חינמי.',
  };
}

export function runLocalQuizGeneration(project: ExtractedProject): QuizApiResponse {
  const staticSummary = analyzeProjectStatic(
    project.payloadFiles,
    project.assetList,
    project.projectName
  );
  const questions = buildDeterministicQuizFallback(staticSummary, project.payloadFiles);
  return {
    questions,
    countsByLevel: { 1: 5, 2: 5, 3: 5, 4: 5, 5: 5 },
    totalQuestions: questions.length,
    aiMode: 'static-fallback',
    warning:
      'הופקו 25 שאלות בגרות (5 בכל רמת קושי) ישירות בדפדפן על בסיס המחלקות והקוד בפרויקט.',
  };
}

function extractCodeIdentifiers(fileContent = ''): string[] {
  const names = new Set<string>();
  for (const m of fileContent.matchAll(/\b(?:class|interface|object)\s+([A-Z]\w{2,})/g)) {
    names.add(m[1]);
  }
  for (const m of fileContent.matchAll(/\b(?:public|private|protected|override|fun)\s+(?:[\w<>?\[\]]+\s+)?([a-zA-Z_]\w{3,})\s*\(/g)) {
    const id = m[1];
    if (!['if', 'for', 'while', 'switch', 'catch', 'return', 'super', 'this'].includes(id)) {
      names.add(id);
    }
  }
  return [...names].slice(0, 12);
}

export function runLocalAnswerGrading({
  keyPoints,
  studentAnswer,
  relatedFile = '',
  fileContent = '',
}: {
  keyPoints: string[];
  studentAnswer: string;
  relatedFile?: string;
  fileContent?: string;
}): AnswerGrade {
  const normalized = studentAnswer.toLowerCase();
  const words = normalized.split(/\s+/).filter((w) => w.length >= 2);
  const matchedPoints: string[] = [];
  const missingPoints: string[] = [];

  for (const kp of keyPoints) {
    const tokens = kp
      .toLowerCase()
      .replace(/[.,;:!?()״"'/]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    const hit = tokens.some((t) => {
      if (normalized.includes(t)) return true;
      if (/[\u0590-\u05ff]{4,}/.test(t)) {
        const stem = t.replace(/^[והבלמכש]/, '');
        return stem.length >= 3 && normalized.includes(stem);
      }
      return false;
    });
    if (hit) matchedPoints.push(kp);
    else missingPoints.push(kp);
  }

  const identifiers = extractCodeIdentifiers(fileContent);
  const fileBase = relatedFile.split('/').pop()?.replace(/\.[^.]+$/, '') || '';
  const mentionedIds = [fileBase, ...identifiers].filter(
    (id) => id && id.length >= 4 && normalized.includes(id.toLowerCase())
  );
  const uniqueMentioned = [...new Set(mentionedIds)];

  const ratio =
    keyPoints.length > 0
      ? matchedPoints.length / keyPoints.length
      : words.length >= 12
      ? 0.7
      : 0.4;
  const lengthBoost = words.length >= 22 ? 15 : words.length >= 10 ? 8 : 0;
  const codeRefBoost = Math.min(12, uniqueMentioned.length * 4);
  const score = Math.max(15, Math.min(96, Math.round(ratio * 73 + lengthBoost + codeRefBoost)));
  const verdict: AnswerGrade['verdict'] =
    score >= 85 ? 'excellent' : score >= 70 ? 'good' : score >= 45 ? 'partial' : 'needs_work';

  const idNote =
    uniqueMentioned.length > 0
      ? ` יפה שהתייחסת ישירות ל-${uniqueMentioned.slice(0, 3).join(', ')} בקוד.`
      : '';

  return {
    score,
    verdict,
    feedback: `התשובה נבדקה אוטומטית בדפדפן מול נקודות המפתח של השאלה ומונחי הקוד.${idNote} מומלץ להשוות אותה גם לתשובת המופת למטה.`,
    matchedPoints,
    missingPoints,
    examTip: 'בבגרות בע״פ כדאי לציין את שם המחלקה והפונקציה ולהראות לבוחן את השורות בקוד.',
  };
}
