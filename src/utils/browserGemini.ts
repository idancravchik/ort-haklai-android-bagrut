import {
  analyzeProjectStatic,
  buildDeterministicQuizFallback,
  buildDeterministicRubricFallback,
  enforceRubricVerdict,
} from '../../lib/staticAnalyzer.js';
import type {
  AnswerGrade,
  ExtractedProject,
  ProjectFile,
  QuizApiResponse,
  QuizQuestion,
  RubricApiResponse,
  RubricReport,
} from '../types';

const MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'];

const MANDATORY_TITLES: Record<number, string> = {
  1: 'אפליקציית אנדרואיד עובדת ללא קריסות',
  2: 'לוגיקה מורכבת',
  3: 'ממשק גרפי אינטראקטיבי ומספר מסכים',
  4: 'אירועים, מאזינים והרשאות זמן-ריצה',
};

const QUALITY_TITLES: Record<number, string> = {
  11: 'רמת קושי, מקוריות ומורכבות הקוד',
  12: 'תכנות מונחה עצמים (OOP) והפרדת לוגיקה ותצוגה (MVC/MVVM)',
  13: 'שימוש בתפריטים ו/או תיבות דו-שיח',
  14: 'מוסכמות, סגנון תכנות ותיעוד (כולל ציון קוד חיצוני/AI)',
  15: 'מבני נתונים מתאימים לפרויקט',
  16: 'שימוש רלוונטי ומותאם בתכני החובה',
};

const LEVEL_SHORT_LABELS: Record<number, string> = {
  1: 'רמה 1 · מבנה וניווט',
  2: 'רמה 2 · אירועים וזרימה',
  3: 'רמה 3 · DB ו-OOP',
  4: 'רמה 4 · תיאוריה והרחבות',
  5: 'רמה 5 · אתגר בגרות',
};

export function isStaticHost(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.hostname.endsWith('.github.io') ||
    window.location.protocol === 'file:'
  );
}

function parseJsonClean(raw: string): Record<string, any> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function resolveFilePath(candidate: unknown, files: ProjectFile[]): string {
  if (typeof candidate !== 'string' || !candidate.trim()) return files[0]?.path || '';
  const clean = candidate.replace(/\\/g, '/').trim();
  const exact = files.find((f) => f.path === clean);
  if (exact) return exact.path;
  const suffix = files.find((f) => f.path.endsWith(clean) || clean.endsWith(f.path));
  if (suffix) return suffix.path;
  const base = clean.split('/').pop();
  if (base) {
    const byBase = files.find(
      (f) => f.path.split('/').pop()?.toLowerCase() === base.toLowerCase()
    );
    if (byBase) return byBase.path;
  }
  return clean;
}

function sanitizeFiles(list: unknown, files: ProjectFile[]): string[] {
  if (!Array.isArray(list)) return [];
  const mapped = list
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .map((x) => resolveFilePath(x, files));
  return [...new Set(mapped)].slice(0, 6);
}

function formatFiles(files: ProjectFile[], maxChars = 48_000): string {
  const score = (p: string) => {
    if (/AndroidManifest\.xml$/i.test(p)) return 0;
    if (/build\.gradle|libs\.versions\.toml|\.csproj$/i.test(p)) return 1;
    if (/\.(java|kt|cs|py)$/i.test(p)) return 2;
    if (/\/menu\//i.test(p)) return 3;
    if (/\/layout\//i.test(p)) return 4;
    return 5;
  };
  const ordered = [...files].sort((a, b) => score(a.path) - score(b.path));
  let out = '';
  for (const f of ordered) {
    const snippet =
      f.content.length > 6000 ? `${f.content.slice(0, 6000)}\n// ... [truncated]` : f.content;
    const block = `\n=== FILE: ${f.path} ===\n${snippet}\n`;
    if (out.length + block.length > maxChars) break;
    out += block;
  }
  return out;
}

async function callGeminiDirectJson(
  userApiKey: string,
  systemInstruction: string,
  userPrompt: string
): Promise<Record<string, any>> {
  const apiKey = userApiKey.trim();
  if (!apiKey) throw new Error('Missing user API key');

  let lastErr: unknown = null;
  for (const model of MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!res.ok) {
        const err = new Error(`Gemini HTTP ${res.status}`);
        (err as { status?: number }).status = res.status;
        throw err;
      }
      const data = await res.json();
      const text =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p?.text || '')
          .join('') || '';
      if (!text) throw new Error('Empty Gemini response');
      return parseJsonClean(text);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Gemini direct call failed');
}

export async function analyzeRubricInBrowserAI(
  project: ExtractedProject,
  userApiKey: string
): Promise<RubricApiResponse> {
  const staticSummary = analyzeProjectStatic(
    project.payloadFiles,
    project.assetList,
    project.projectName
  );
  const files = project.payloadFiles;

  const systemInstruction = `אתה בוחן בגרות מוסמך של משרד החינוך בישראל במקצוע "תכנון ותכנות מערכות" — חלופה טלפונים חכמים (5 יח"ל, תשפ"ז), המלווה את תלמידי בית ספר אורט חקלאי.
החזר אך ורק אובייקט JSON תקין בעברית (למעט שמות קבצים ומונחי קוד באנגלית) עם המבנה הבא:
{
  "overallSummary": "string",
  "mandatoryGate": [{ "id": 1..4, "title": "string", "status": "pass|partial|fail|manual", "explanation": "string", "evidenceFiles": ["path"] }],
  "section5AI": { "detected": boolean, "validTrack": "string", "countsAsSection6": boolean, "status": "pass|partial|fail", "explanation": "string", "evidenceFiles": ["path"], "futureNote2027_2028": "string" },
  "section6Core": { "detectedTopics": [{ "topicNumber": number, "name": "string", "status": "pass|partial|fail", "explanation": "string", "evidenceFiles": ["path"], "note": "string" }] },
  "section7Database": { "status": "pass|partial|fail", "dbType": "string", "hasRead": boolean, "hasWrite": boolean, "isRemoteSync": boolean, "grantsTwoSection10Credits": boolean, "explanation": "string", "evidenceFiles": ["path"] },
  "section8Advanced": { "section9Topics": [{ "topicNumber": number, "name": "string", "status": "pass|partial|fail", "explanation": "string", "evidenceFiles": ["path"] }], "section10Topics": [{ "topicNumber": number, "name": "string", "status": "pass|partial|fail", "explanation": "string", "evidenceFiles": ["path"] }], "explanation": "string" },
  "qualityMetrics": [{ "id": 11..16, "title": "string", "rating": "strong|moderate|weak", "explanation": "string", "evidenceFiles": ["path"] }],
  "bonusPotential": { "eligible": boolean, "estimatedPoints": 0..10, "reason": "string" },
  "estimatedCodeReadinessScore": 0..100,
  "actionItems": [{ "priority": "critical|important|bonus", "title": "string", "description": "string", "rubricRef": "string" }]
}
כללי המחוון: דרישה 1 סמן "manual" אם יש Manifest תקין. סעיף 5 AI תקין מחליף נושא מסעיף 6. SharedPreferences אינו DB. DB מרוחק עם קריאה+כתיבה+סנכרון מזכה ב-2 נושאים מסעיף 10. החזר רק שמות קבצים שקיימים ברשימה.`;

  const prompt = `פרויקט: ${staticSummary.projectName} (${staticSummary.packageName})
ממצאים סטטיים: ${JSON.stringify(staticSummary)}
קבצים:\n${files.map((f) => f.path).join('\n')}
קוד:\n${formatFiles(files)}`;

  const data = await callGeminiDirectJson(userApiKey, systemInstruction, prompt);
  const fallbackReport = buildDeterministicRubricFallback(staticSummary);

  const normalized: RubricReport = {
    ...fallbackReport,
    overallSummary: String(data.overallSummary || fallbackReport.overallSummary),
    mandatoryGate: [1, 2, 3, 4].map((id) => {
      const found = Array.isArray(data.mandatoryGate)
        ? data.mandatoryGate.find((m: any) => Number(m.id) === id)
        : null;
      const fb = fallbackReport.mandatoryGate.find((m) => m.id === id)!;
      return {
        id,
        title: String(found?.title || MANDATORY_TITLES[id] || fb.title),
        status:
          id === 1 && found?.status === 'pass'
            ? 'manual'
            : ((found?.status || fb.status) as RubricReport['mandatoryGate'][number]['status']),
        explanation: String(found?.explanation || fb.explanation),
        evidenceFiles: sanitizeFiles(found?.evidenceFiles, files),
      };
    }),
    section5AI: {
      detected: Boolean(data.section5AI?.detected),
      validTrack: String(data.section5AI?.validTrack || ''),
      countsAsSection6: Boolean(
        data.section5AI?.detected && data.section5AI?.countsAsSection6
      ),
      status: data.section5AI?.status || (data.section5AI?.detected ? 'pass' : 'fail'),
      explanation: String(data.section5AI?.explanation || fallbackReport.section5AI.explanation),
      evidenceFiles: sanitizeFiles(data.section5AI?.evidenceFiles, files),
      futureNote2027_2028: String(
        data.section5AI?.futureNote2027_2028 ||
          'לתשומת לב: החל מתשפ״ח סעיף 5 (AI) יהפוך לדרישת חובה עבור 5 יח״ל.'
      ),
    },
    section6Core: {
      ...fallbackReport.section6Core,
      detectedTopics: Array.isArray(data.section6Core?.detectedTopics)
        ? data.section6Core.detectedTopics.map((t: any) => ({
            topicNumber: Number(t.topicNumber) || 0,
            name: String(t.name || ''),
            status: (t.status || 'pass') as 'pass' | 'partial' | 'fail',
            explanation: String(t.explanation || ''),
            evidenceFiles: sanitizeFiles(t.evidenceFiles, files),
            note: String(t.note || ''),
          }))
        : fallbackReport.section6Core.detectedTopics,
    },
    section7Database: {
      status: data.section7Database?.status || fallbackReport.section7Database.status,
      dbType: String(data.section7Database?.dbType || fallbackReport.section7Database.dbType),
      hasRead: Boolean(data.section7Database?.hasRead),
      hasWrite: Boolean(data.section7Database?.hasWrite),
      isRemoteSync: Boolean(data.section7Database?.isRemoteSync),
      grantsTwoSection10Credits: Boolean(data.section7Database?.grantsTwoSection10Credits),
      explanation: String(
        data.section7Database?.explanation || fallbackReport.section7Database.explanation
      ),
      evidenceFiles: sanitizeFiles(data.section7Database?.evidenceFiles, files),
    },
    section8Advanced: {
      ...fallbackReport.section8Advanced,
      section9Topics: Array.isArray(data.section8Advanced?.section9Topics)
        ? data.section8Advanced.section9Topics.map((t: any) => ({
            topicNumber: Number(t.topicNumber) || 0,
            name: String(t.name || ''),
            status: (t.status || 'pass') as 'pass' | 'partial' | 'fail',
            explanation: String(t.explanation || ''),
            evidenceFiles: sanitizeFiles(t.evidenceFiles, files),
          }))
        : fallbackReport.section8Advanced.section9Topics,
      section10Topics: Array.isArray(data.section8Advanced?.section10Topics)
        ? data.section8Advanced.section10Topics.map((t: any) => ({
            topicNumber: Number(t.topicNumber) || 0,
            name: String(t.name || ''),
            status: (t.status || 'pass') as 'pass' | 'partial' | 'fail',
            explanation: String(t.explanation || ''),
            evidenceFiles: sanitizeFiles(t.evidenceFiles, files),
          }))
        : fallbackReport.section8Advanced.section10Topics,
      explanation: String(
        data.section8Advanced?.explanation || fallbackReport.section8Advanced.explanation
      ),
    },
    qualityMetrics: [11, 12, 13, 14, 15, 16].map((id) => {
      const found = Array.isArray(data.qualityMetrics)
        ? data.qualityMetrics.find((q: any) => Number(q.id) === id)
        : null;
      const fb = fallbackReport.qualityMetrics.find((q) => q.id === id)!;
      return {
        id,
        title: String(found?.title || QUALITY_TITLES[id] || fb.title),
        rating: (found?.rating || fb.rating) as 'strong' | 'moderate' | 'weak',
        explanation: String(found?.explanation || fb.explanation),
        evidenceFiles: sanitizeFiles(found?.evidenceFiles, files),
      };
    }),
    bonusPotential: {
      eligible: Boolean(data.bonusPotential?.eligible),
      estimatedPoints: Math.max(
        0,
        Math.min(10, Number(data.bonusPotential?.estimatedPoints) || 0)
      ),
      reason: String(data.bonusPotential?.reason || fallbackReport.bonusPotential.reason),
    },
    estimatedCodeReadinessScore: Math.max(
      0,
      Math.min(
        100,
        Number(data.estimatedCodeReadinessScore) || fallbackReport.estimatedCodeReadinessScore
      )
    ),
    actionItems: Array.isArray(data.actionItems)
      ? data.actionItems.slice(0, 8).map((a: any) => ({
          priority: (a.priority || 'important') as 'critical' | 'important' | 'bonus',
          title: String(a.title || ''),
          description: String(a.description || ''),
          rubricRef: String(a.rubricRef || ''),
        }))
      : fallbackReport.actionItems,
  };

  return {
    staticSummary,
    report: enforceRubricVerdict(normalized),
    aiMode: 'gemini',
    warning: null,
  };
}

export async function generateQuizInBrowserAI(
  project: ExtractedProject,
  userApiKey: string
): Promise<QuizApiResponse> {
  const staticSummary = analyzeProjectStatic(
    project.payloadFiles,
    project.assetList,
    project.projectName
  );
  const files = project.payloadFiles;
  const fallbackAll = buildDeterministicQuizFallback(staticSummary, files);

  const systemInstruction = `אתה בוחן בגרות מנוסה של משרד החינוך במדעי המחשב / הנדסת תוכנה (אנדרואיד 5 יח"ל, תשפ"ז) בבית ספר אורט חקלאי.
צור בדיוק 25 שאלות פתוחות בעברית המבוססות ספציפית על הקוד, שמות המחלקות, הפונקציות, המסכים ובסיס הנתונים של הפרויקט.
החזר אך ורק אובייקט JSON תקין עם 5 המפתחות level1..level5, שבכל אחד מערך של בדיוק 5 שאלות במבנה:
{ "question": "string", "category": "string", "rubricRef": "string", "relatedFile": "path", "codeSymbolOrLine": "string", "hint": "string", "modelAnswer": "string", "keyPoints": ["string"] }`;

  const prompt = `פרויקט: ${staticSummary.projectName} (${staticSummary.packageName})
קבצים:\n${files.map((f) => f.path).join('\n')}
קוד:\n${formatFiles(files)}`;

  const data = await callGeminiDirectJson(userApiKey, systemInstruction, prompt);
  const questions: QuizQuestion[] = [];
  const countsByLevel: Record<number, number> = {};

  for (const level of [1, 2, 3, 4, 5] as const) {
    const rawArr = Array.isArray(data[`level${level}`]) ? data[`level${level}`] : [];
    const fallbackForLevel = fallbackAll.filter((q) => q.level === level);
    const picked: QuizQuestion[] = [];

    for (let i = 0; i < 5; i++) {
      const item = rawArr[i];
      if (item && typeof item.question === 'string' && item.question.trim().length > 8) {
        picked.push({
          id: `q-${level}-${i + 1}`,
          number: (level - 1) * 5 + i + 1,
          level,
          levelTitle: LEVEL_SHORT_LABELS[level],
          question: item.question.trim(),
          category: String(item.category || LEVEL_SHORT_LABELS[level]).slice(0, 80),
          rubricRef: String(item.rubricRef || 'שליטה בקוד ותיאוריה').slice(0, 80),
          relatedFile: resolveFilePath(item.relatedFile, files),
          codeSymbolOrLine: String(item.codeSymbolOrLine || '').slice(0, 100),
          hint: String(item.hint || 'עבור על הקובץ המקושר ובדוק את הלוגיקה.'),
          modelAnswer: String(item.modelAnswer || ''),
          keyPoints: Array.isArray(item.keyPoints)
            ? item.keyPoints.map((k: unknown) => String(k)).filter(Boolean).slice(0, 5)
            : [],
        });
      } else if (fallbackForLevel[i]) {
        picked.push({
          ...fallbackForLevel[i],
          id: `q-${level}-${i + 1}`,
          number: (level - 1) * 5 + i + 1,
        });
      }
    }
    countsByLevel[level] = picked.length;
    questions.push(...picked);
  }

  return {
    questions,
    countsByLevel,
    totalQuestions: questions.length,
    aiMode: 'gemini',
    warning: null,
  };
}

export async function gradeAnswerInBrowserAI({
  question,
  modelAnswer,
  keyPoints,
  relatedFile,
  fileContent,
  studentAnswer,
  userApiKey,
}: {
  question: string;
  modelAnswer: string;
  keyPoints: string[];
  relatedFile: string;
  fileContent: string;
  studentAnswer: string;
  userApiKey: string;
}): Promise<AnswerGrade> {
  const systemInstruction = `אתה בוחן בגרות מקצועי, הוגן ותומך (אנדרואיד 5 יח"ל, תשפ"ז) בבית ספר אורט חקלאי.
בדוק תשובה פתוחה בעברית של תלמיד והחזר אך ורק אובייקט JSON:
{ "score": 0..100, "verdict": "excellent|good|partial|needs_work", "feedback": "string", "matchedPoints": ["string"], "missingPoints": ["string"], "examTip": "string" }`;

  const prompt = `שאלה: ${question}
קובץ מקושר: ${relatedFile}
תשובת מופת: ${modelAnswer}
נקודות מפתח: ${JSON.stringify(keyPoints)}
${fileContent ? `\nקטע מהקובץ:\n${fileContent.slice(0, 6000)}\n` : ''}
תשובת התלמיד:\n"""\n${studentAnswer}\n"""`;

  const data = await callGeminiDirectJson(userApiKey, systemInstruction, prompt);
  const score = Math.max(0, Math.min(100, Math.round(Number(data.score) || 0)));
  const verdict: AnswerGrade['verdict'] =
    score >= 85 ? 'excellent' : score >= 70 ? 'good' : score >= 45 ? 'partial' : 'needs_work';

  return {
    score,
    verdict,
    feedback: String(data.feedback || ''),
    matchedPoints: Array.isArray(data.matchedPoints)
      ? data.matchedPoints.map(String).slice(0, 6)
      : [],
    missingPoints: Array.isArray(data.missingPoints)
      ? data.missingPoints.map(String).slice(0, 6)
      : [],
    examTip: String(data.examTip || ''),
  };
}
