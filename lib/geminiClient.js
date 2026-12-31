import { GoogleGenAI } from '@google/genai';
import {
  MANDATORY_ITEMS,
  QUALITY_METRICS,
  QUIZ_LEVELS,
  SECTION_5_AI_TRACKS,
  SECTION_6_TOPICS,
  SECTION_9_TOPICS,
  SECTION_10_TOPICS,
} from './rubricDefinition.js';
import {
  buildDeterministicQuizFallback,
  buildDeterministicRubricFallback,
  enforceRubricVerdict,
} from './staticAnalyzer.js';

export const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
export const FALLBACK_MODEL = 'gemini-helium';

function getEnvApiKey() {
  return (process.env.ORT_GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
}

let cachedClient = null;
let cachedEnvKey = '';
let preferBearerForEnvKey = false;

function getClient(userApiKey) {
  const cleanUserKey = typeof userApiKey === 'string' ? userApiKey.trim() : '';
  if (cleanUserKey) {
    return new GoogleGenAI({ apiKey: cleanUserKey });
  }
  const envKey = getEnvApiKey();
  if (!envKey) return null;
  if (!cachedClient || cachedEnvKey !== envKey) {
    cachedClient = new GoogleGenAI({ apiKey: envKey });
    cachedEnvKey = envKey;
  }
  return cachedClient;
}

export function isAIConfigured() {
  return Boolean(getEnvApiKey());
}

function parseModelJson(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Empty model response');
  }
  let cleaned = rawText.trim();
  // Strip accidental markdown fences
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  return JSON.parse(cleaned);
}

function extractErrorCodeAndMessage(err) {
  const status = Number(err?.statusCode || err?.status || 0);
  const raw = String(err?.body || err?.message || err || '');
  return { status, raw };
}

function isApiKeyInvalidError(err) {
  const { raw } = extractErrorCodeAndMessage(err);
  return /API_KEY_INVALID|API key not valid/i.test(raw);
}

function isCreditsDepletedError(err) {
  const { status, raw } = extractErrorCodeAndMessage(err);
  return status === 402 || /prepayment credits are depleted|"code":\s*402/i.test(raw);
}

function buildUserWarning(err, fallbackText) {
  if (isCreditsDepletedError(err)) {
    return 'מכסת ה-AI המוגדרת בשרת הסתיימה — מוצג ניתוח מובנה מלא. ניתן להזין מפתח Gemini חינמי זמני בכפתור "מפתח AI" למעלה.';
  }
  if (isApiKeyInvalidError(err)) {
    return 'מפתח ה-AI שסופק אינו תקין — מוצג ניתוח מובנה מלא. בדקו את המפתח או הזינו מפתח חינמי חדש מ-Google AI Studio.';
  }
  return fallbackText;
}

async function callBearerOpenAICompat({ model, systemInstruction, input, schema, apiKey }) {
  const schemaText = schema
    ? `\nהחזר אך ורק אובייקט JSON תקין התואם בדיוק לשמות השדות והטיפוסים בסכמה הבאה (ללא טקסט נוסף לפני או אחרי):\n${JSON.stringify(schema)}`
    : '';
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: `${systemInstruction}${schemaText}` },
        { role: 'user', content: input },
      ],
      response_format: { type: 'json_object' },
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Bearer API error ${res.status}`);
    err.statusCode = res.status;
    err.body = text.slice(0, 400);
    throw err;
  }
  const json = JSON.parse(text);
  const content = json?.choices?.[0]?.message?.content;
  return parseModelJson(content);
}

async function callStructuredJson({ systemInstruction, input, schema, userApiKey }) {
  const cleanUserKey = typeof userApiKey === 'string' ? userApiKey.trim() : '';
  const envKey = getEnvApiKey();
  const models = [PRIMARY_MODEL, FALLBACK_MODEL].filter((m, i, arr) => arr.indexOf(m) === i);
  let lastError = null;

  // Fast path: once env key is detected as proxy-swapped Bearer secret, go directly to Bearer endpoint
  if (!cleanUserKey && envKey && preferBearerForEnvKey) {
    for (const model of models) {
      try {
        const parsed = await callBearerOpenAICompat({
          model,
          systemInstruction,
          input,
          schema,
          apiKey: envKey,
        });
        return { data: parsed, modelUsed: model };
      } catch (err) {
        lastError = err;
        const { status } = extractErrorCodeAndMessage(err);
        console.warn(`[geminiClient] Bearer ${model} failed (status=${status || 'n/a'})`);
        if (isCreditsDepletedError(err)) throw err;
      }
    }
    throw lastError || new Error('Gemini API call failed');
  }

  const client = getClient(cleanUserKey);
  if (!client) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.statusCode = 401;
    throw err;
  }

  let tryBearerProxy = false;

  for (const model of models) {
    try {
      const interaction = await client.interactions.create({
        model,
        store: false,
        system_instruction: systemInstruction,
        input,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });
      const parsed = parseModelJson(interaction.output_text);
      return { data: parsed, modelUsed: model };
    } catch (err) {
      lastError = err;
      const { status } = extractErrorCodeAndMessage(err);
      console.warn(`[geminiClient] Model ${model} failed (status=${status || 'n/a'})`);
      if (!cleanUserKey && isApiKeyInvalidError(err) && envKey) {
        preferBearerForEnvKey = true;
        tryBearerProxy = true;
        break;
      }
      if (isCreditsDepletedError(err) || (cleanUserKey && isApiKeyInvalidError(err))) {
        throw err;
      }
    }
  }

  // Fallback for proxy-swapped Bearer secret environments
  if (tryBearerProxy && envKey) {
    for (const model of models) {
      try {
        const parsed = await callBearerOpenAICompat({
          model,
          systemInstruction,
          input,
          schema,
          apiKey: envKey,
        });
        return { data: parsed, modelUsed: model };
      } catch (err) {
        lastError = err;
        const { status } = extractErrorCodeAndMessage(err);
        console.warn(`[geminiClient] Bearer fallback ${model} failed (status=${status || 'n/a'})`);
        if (isCreditsDepletedError(err)) {
          throw err;
        }
      }
    }
  }

  throw lastError || new Error('Gemini API call failed');
}

function formatFilesForPrompt(files, maxChars = 65_000) {
  // Prioritize Manifest, Gradle, source code, then XML layouts/menus
  const score = (path) => {
    if (/AndroidManifest\.xml$/i.test(path)) return 0;
    if (/build\.gradle|libs\.versions\.toml|\.csproj$/i.test(path)) return 1;
    if (/\.(java|kt|cs|py)$/i.test(path)) return 2;
    if (/\/menu\//i.test(path)) return 3;
    if (/\/layout\//i.test(path)) return 4;
    return 5;
  };
  const ordered = [...files].sort((a, b) => score(a.path) - score(b.path));
  let out = '';
  for (const f of ordered) {
    const snippet = f.content.length > 7000 ? f.content.slice(0, 7000) + '\n// ... [truncated]' : f.content;
    const block = `\n=== FILE: ${f.path} ===\n${snippet}\n`;
    if (out.length + block.length > maxChars) break;
    out += block;
  }
  return out;
}

function resolveFilePath(candidate, files) {
  if (!candidate || typeof candidate !== 'string') return files[0]?.path || '';
  const clean = candidate.replace(/\\/g, '/').trim();
  const exact = files.find((f) => f.path === clean);
  if (exact) return exact.path;
  const suffix = files.find((f) => f.path.endsWith(clean) || clean.endsWith(f.path));
  if (suffix) return suffix.path;
  const base = clean.split('/').pop();
  if (base) {
    const byBase = files.find((f) => f.path.split('/').pop()?.toLowerCase() === base.toLowerCase());
    if (byBase) return byBase.path;
  }
  return clean;
}

function sanitizeEvidenceFiles(list, files) {
  if (!Array.isArray(list)) return [];
  const resolved = list
    .filter((x) => typeof x === 'string' && x.trim().length > 0)
    .map((x) => resolveFilePath(x, files));
  return [...new Set(resolved)].slice(0, 6);
}

const RUBRIC_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    overallSummary: { type: 'string' },
    mandatoryGate: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          title: { type: 'string' },
          status: { type: 'string', enum: ['pass', 'partial', 'fail', 'manual'] },
          explanation: { type: 'string' },
          evidenceFiles: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'title', 'status', 'explanation', 'evidenceFiles'],
      },
    },
    section5AI: {
      type: 'object',
      properties: {
        detected: { type: 'boolean' },
        validTrack: { type: 'string' },
        countsAsSection6: { type: 'boolean' },
        status: { type: 'string', enum: ['pass', 'partial', 'fail'] },
        explanation: { type: 'string' },
        evidenceFiles: { type: 'array', items: { type: 'string' } },
        futureNote2027_2028: { type: 'string' },
      },
      required: ['detected', 'validTrack', 'countsAsSection6', 'status', 'explanation', 'evidenceFiles', 'futureNote2027_2028'],
    },
    section6Core: {
      type: 'object',
      properties: {
        detectedTopics: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topicNumber: { type: 'integer' },
              name: { type: 'string' },
              status: { type: 'string', enum: ['pass', 'partial', 'fail'] },
              explanation: { type: 'string' },
              evidenceFiles: { type: 'array', items: { type: 'string' } },
              note: { type: 'string' },
            },
            required: ['topicNumber', 'name', 'status', 'explanation', 'evidenceFiles'],
          },
        },
      },
      required: ['detectedTopics'],
    },
    section7Database: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['pass', 'partial', 'fail'] },
        dbType: { type: 'string' },
        hasRead: { type: 'boolean' },
        hasWrite: { type: 'boolean' },
        isRemoteSync: { type: 'boolean' },
        grantsTwoSection10Credits: { type: 'boolean' },
        explanation: { type: 'string' },
        evidenceFiles: { type: 'array', items: { type: 'string' } },
      },
      required: ['status', 'dbType', 'hasRead', 'hasWrite', 'isRemoteSync', 'grantsTwoSection10Credits', 'explanation', 'evidenceFiles'],
    },
    section8Advanced: {
      type: 'object',
      properties: {
        section9Topics: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topicNumber: { type: 'integer' },
              name: { type: 'string' },
              status: { type: 'string', enum: ['pass', 'partial', 'fail'] },
              explanation: { type: 'string' },
              evidenceFiles: { type: 'array', items: { type: 'string' } },
            },
            required: ['topicNumber', 'name', 'status', 'explanation', 'evidenceFiles'],
          },
        },
        section10Topics: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topicNumber: { type: 'integer' },
              name: { type: 'string' },
              status: { type: 'string', enum: ['pass', 'partial', 'fail'] },
              explanation: { type: 'string' },
              evidenceFiles: { type: 'array', items: { type: 'string' } },
            },
            required: ['topicNumber', 'name', 'status', 'explanation', 'evidenceFiles'],
          },
        },
        explanation: { type: 'string' },
      },
      required: ['section9Topics', 'section10Topics', 'explanation'],
    },
    qualityMetrics: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          title: { type: 'string' },
          rating: { type: 'string', enum: ['strong', 'moderate', 'weak'] },
          explanation: { type: 'string' },
          evidenceFiles: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'title', 'rating', 'explanation', 'evidenceFiles'],
      },
    },
    bonusPotential: {
      type: 'object',
      properties: {
        eligible: { type: 'boolean' },
        estimatedPoints: { type: 'integer' },
        reason: { type: 'string' },
      },
      required: ['eligible', 'estimatedPoints', 'reason'],
    },
    estimatedCodeReadinessScore: { type: 'integer' },
    actionItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          priority: { type: 'string', enum: ['critical', 'important', 'bonus'] },
          title: { type: 'string' },
          description: { type: 'string' },
          rubricRef: { type: 'string' },
        },
        required: ['priority', 'title', 'description', 'rubricRef'],
      },
    },
  },
  required: [
    'overallSummary',
    'mandatoryGate',
    'section5AI',
    'section6Core',
    'section7Database',
    'section8Advanced',
    'qualityMetrics',
    'bonusPotential',
    'estimatedCodeReadinessScore',
    'actionItems',
  ],
};

const QUIZ_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    category: { type: 'string' },
    rubricRef: { type: 'string' },
    relatedFile: { type: 'string' },
    codeSymbolOrLine: { type: 'string' },
    hint: { type: 'string' },
    modelAnswer: { type: 'string' },
    keyPoints: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'question',
    'category',
    'rubricRef',
    'relatedFile',
    'codeSymbolOrLine',
    'hint',
    'modelAnswer',
    'keyPoints',
  ],
};

const QUIZ_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    level1: { type: 'array', items: QUIZ_ITEM_SCHEMA },
    level2: { type: 'array', items: QUIZ_ITEM_SCHEMA },
    level3: { type: 'array', items: QUIZ_ITEM_SCHEMA },
    level4: { type: 'array', items: QUIZ_ITEM_SCHEMA },
    level5: { type: 'array', items: QUIZ_ITEM_SCHEMA },
  },
  required: ['level1', 'level2', 'level3', 'level4', 'level5'],
};

const GRADE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer' },
    verdict: { type: 'string', enum: ['excellent', 'good', 'partial', 'needs_work'] },
    feedback: { type: 'string' },
    matchedPoints: { type: 'array', items: { type: 'string' } },
    missingPoints: { type: 'array', items: { type: 'string' } },
    examTip: { type: 'string' },
  },
  required: ['score', 'verdict', 'feedback', 'matchedPoints', 'missingPoints', 'examTip'],
};

export async function analyzeRubricWithAI(staticSummary, files, userApiKey = '') {
  const cleanUserKey = typeof userApiKey === 'string' ? userApiKey.trim() : '';
  if (!cleanUserKey && !isAIConfigured()) {
    return {
      report: buildDeterministicRubricFallback(staticSummary),
      aiMode: 'static-fallback',
      warning: 'מנוע ה-AI אינו מוגדר כרגע — מוצג ניתוח סטטי מלא. ניתן להזין מפתח Gemini חינמי זמני בכפתור "מפתח AI" למעלה.',
    };
  }

  const systemInstruction = `אתה בוחן בגרות מוסמך של משרד החינוך בישראל במקצוע "תכנון ותכנות מערכות" — חלופה טלפונים חכמים (5 יח"ל, תשפ"ז), המלווה את תלמידי בית ספר אורט חקלאי.
תפקידך לנתח פרויקט אנדרואיד שהועלה ולהחזיר דו"ח מחוון מדויק, אמין, ברור והוגן בעברית בלבד (למעט מונחי קוד/שמות קבצים באנגלית).
כללים מחייבים מהמחוון (תשפ"ז):
- דרישות חובה 1–4: אם אחת חסרה הפרויקט נפסל (ציון 0). דרישה 1 (הרצה ללא קריסות) תסומן תמיד "manual" אם המבנה תקין כי הרצה חיה נבדקת בבחינה (או "fail" אם אין Manifest/מבנה אנדרואיד).
- סעיף 5 (AI, 4 נתיבים): בתשפ"ז כל נתיב תקין בסעיף 5 נחשב כנושא מסעיף 6 ויכול להחליף נושא אחד (בתשפ"ח יהפוך לחובה). Teachable Machine ללא קוד אימון אלגוריתמי אינו קביל.
- סעיף 6: חובה לפחות 2 נושאים (סעיף 5 תקין מחליף 1). Service שמכיל רק MediaPlayer אינו עונה על 6.4. ContentProvider חייב <provider> ב-Manifest. ציין ש-6.3 עובר לסעיף 10 בתשפ"ח ו-6.7 יבוטל.
- סעיף 7 (DB): חובה כתיבה וגם קריאה בבסיס נתונים אמיתי (Room/SQLite/Firebase RTDB/Firestore/MySQL). SharedPreferences / קובץ טקסט / JSON / XML אינם נחשבים DB! בסיס נתונים מרוחק עם קריאה+כתיבה+עדכון סינכרוני מזכה אוטומטית ב-2 נושאים מסעיף 10 (grantsTwoSection10Credits=true).
- סעיף 8 (הרכב הרחבות): אפשרות 1 = לפחות 3 נושאים מסעיף 9. אפשרות 2 = לפחות 2 נושאים מסעיף 9 וגם לפחות 2 נושאים מסעיף 10 (כולל זיכוי DB מרוחק).
- סעיפים 11–16: איכות, OOP, תפריטים/דיאלוגים, סגנון ותיעוד (בדוק אם קיים תיעוד לקוד שנלקח מהרשת או נוצר ע"י AI!), מבני נתונים ורלוונטיות.
- החזר אך ורק שמות קבצים שבאמת מופיעים ברשימת הקבצים שהתקבלה!`;

  const rubricDigest = {
    mandatory: MANDATORY_ITEMS.map((m) => `${m.id}. ${m.title}`),
    section5Tracks: SECTION_5_AI_TRACKS.map((t) => `נתיב ${t.track}: ${t.name}`),
    section6Topics: SECTION_6_TOPICS.map((t) => `${t.number}. ${t.name}`),
    section9Topics: SECTION_9_TOPICS.map((t) => `${t.number}. ${t.name}`),
    section10Topics: SECTION_10_TOPICS.map((t) => `${t.number}. ${t.name}`),
    qualityMetrics: QUALITY_METRICS.map((q) => `${q.id}. ${q.title}`),
  };

  const compactStatic = {
    projectName: staticSummary.projectName,
    packageName: staticSummary.packageName,
    languages: staticSummary.languages,
    uiFramework: staticSummary.uiFramework,
    screenCount: staticSummary.screenCount,
    codeLines: staticSummary.codeLines,
    commentRatio: staticSummary.commentRatio,
    hasAttributionComments: staticSummary.hasAttributionComments,
    manifest: staticSummary.manifest,
    dependencies: staticSummary.dependencies,
    assetHighlights: staticSummary.assetHighlights,
    checks: {
      hasManifest: staticSummary.checks.hasManifest,
      hasComplexLogic: staticSummary.checks.hasComplexLogic,
      hasMultipleScreens: staticSummary.checks.hasMultipleScreens,
      hasEvents: staticSummary.checks.hasEvents,
      hasRuntimePermissions: staticSummary.checks.hasRuntimePermissions,
      hasDialogs: staticSummary.checks.hasDialogs,
      hasMenus: staticSummary.checks.hasMenus,
      hasCrashRisks: staticSummary.checks.hasCrashRisks,
      inheritanceCount: staticSummary.checks.inheritanceCount,
      customClassCount: staticSummary.checks.customClassCount,
      hasMvvm: staticSummary.checks.hasMvvm,
    },
    aiDetection: staticSummary.aiDetection,
    section6Detected: staticSummary.section6Detected.map((t) => ({
      topicNumber: t.topicNumber,
      name: t.name,
      status: t.status,
      note: t.note,
      files: [...new Set((t.evidence || []).map((e) => e.file))],
    })),
    database: {
      ...staticSummary.database,
      evidenceFiles: [...new Set(staticSummary.database.evidence.map((e) => e.file))],
    },
    section9Detected: staticSummary.section9Detected.map((t) => ({
      topicNumber: t.topicNumber,
      name: t.name,
      status: t.status,
      files: [...new Set((t.evidence || []).map((e) => e.file))],
    })),
    section10Detected: staticSummary.section10Detected.map((t) => ({
      topicNumber: t.topicNumber,
      name: t.name,
      status: t.status,
      files: [...new Set((t.evidence || []).map((e) => e.file))],
    })),
  };

  const fileNamesList = files.map((f) => f.path).join('\n');
  const formattedCode = formatFilesForPrompt(files, 52_000);

  const input = `נתח את הפרויקט הבא מול מחוון משרד החינוך תשפ"ז (5 יח"ל).
שמור על עקביות מלאה עם הממצאים הקיימים בקוד ואל תמציא מחלקות או קבצים שאינם קיימים!
ב-bonusPotential.estimatedPoints החזר מספר שלם בין 0 ל-10.
ב-estimatedCodeReadinessScore החזר הערכה אינדיקטיבית (0–100) למוכנות הקוד בלבד.
אם לא זוהה נתיב AI, החזר validTrack="" ו-detected=false.

סיכום מחוון רשמי:
${JSON.stringify(rubricDigest, null, 2)}

ממצאי ניתוח סטטי ראשוני:
${JSON.stringify(compactStatic, null, 2)}

רשימת הקבצים בפרויקט:
${fileNamesList}

קוד הפרויקט:
${formattedCode}`;

  try {
    const { data, modelUsed } = await callStructuredJson({
      systemInstruction,
      input,
      schema: RUBRIC_RESPONSE_SCHEMA,
      userApiKey: cleanUserKey,
    });

    // Normalize file references and enforce mandatory 1..4 / quality 11..16 structure
    const normalized = {
      ...data,
      mandatoryGate: MANDATORY_ITEMS.map((def) => {
        const found = (data.mandatoryGate || []).find((m) => Number(m.id) === def.id);
        return {
          id: def.id,
          title: found?.title || def.title,
          status: def.id === 1 && found?.status === 'pass' ? 'manual' : (found?.status || 'manual'),
          explanation: found?.explanation || def.description,
          evidenceFiles: sanitizeEvidenceFiles(found?.evidenceFiles, files),
        };
      }),
      section5AI: {
        detected: Boolean(data.section5AI?.detected),
        validTrack: data.section5AI?.validTrack || '',
        countsAsSection6: Boolean(data.section5AI?.detected && data.section5AI?.countsAsSection6),
        status: data.section5AI?.status || (data.section5AI?.detected ? 'pass' : 'fail'),
        explanation: data.section5AI?.explanation || '',
        evidenceFiles: sanitizeEvidenceFiles(data.section5AI?.evidenceFiles, files),
        futureNote2027_2028:
          data.section5AI?.futureNote2027_2028 ||
          'לתשומת לב: החל מתשפ"ח סעיף 5 (AI) יהפוך לדרישת חובה עבור 5 יח"ל.',
      },
      section6Core: {
        detectedTopics: (data.section6Core?.detectedTopics || []).map((t) => ({
          topicNumber: Number(t.topicNumber) || 0,
          name: t.name || '',
          status: t.status || 'pass',
          explanation: t.explanation || '',
          evidenceFiles: sanitizeEvidenceFiles(t.evidenceFiles, files),
          note: t.note || '',
        })),
      },
      section7Database: {
        status: data.section7Database?.status || 'fail',
        dbType: data.section7Database?.dbType || 'לא זוהה',
        hasRead: Boolean(data.section7Database?.hasRead),
        hasWrite: Boolean(data.section7Database?.hasWrite),
        isRemoteSync: Boolean(data.section7Database?.isRemoteSync),
        grantsTwoSection10Credits: Boolean(data.section7Database?.grantsTwoSection10Credits),
        explanation: data.section7Database?.explanation || '',
        evidenceFiles: sanitizeEvidenceFiles(data.section7Database?.evidenceFiles, files),
      },
      section8Advanced: {
        section9Topics: (data.section8Advanced?.section9Topics || []).map((t) => ({
          topicNumber: Number(t.topicNumber) || 0,
          name: t.name || '',
          status: t.status || 'pass',
          explanation: t.explanation || '',
          evidenceFiles: sanitizeEvidenceFiles(t.evidenceFiles, files),
        })),
        section10Topics: (data.section8Advanced?.section10Topics || []).map((t) => ({
          topicNumber: Number(t.topicNumber) || 0,
          name: t.name || '',
          status: t.status || 'pass',
          explanation: t.explanation || '',
          evidenceFiles: sanitizeEvidenceFiles(t.evidenceFiles, files),
        })),
        explanation: data.section8Advanced?.explanation || '',
      },
      qualityMetrics: QUALITY_METRICS.map((def) => {
        const found = (data.qualityMetrics || []).find((q) => Number(q.id) === def.id);
        return {
          id: def.id,
          title: found?.title || def.title,
          rating: found?.rating || 'moderate',
          explanation: found?.explanation || '',
          evidenceFiles: sanitizeEvidenceFiles(found?.evidenceFiles, files),
        };
      }),
      bonusPotential: {
        eligible: Boolean(data.bonusPotential?.eligible),
        estimatedPoints: Math.max(0, Math.min(10, Number(data.bonusPotential?.estimatedPoints) || 0)),
        reason: data.bonusPotential?.reason || '',
      },
      estimatedCodeReadinessScore: Math.max(
        0,
        Math.min(100, Number(data.estimatedCodeReadinessScore) || 50)
      ),
      actionItems: Array.isArray(data.actionItems) ? data.actionItems.slice(0, 8) : [],
      modelUsed,
    };

    return {
      report: enforceRubricVerdict(normalized),
      aiMode: 'gemini',
    };
  } catch (err) {
    console.warn('[analyzeRubricWithAI] falling back to static analyzer:', extractErrorCodeAndMessage(err).status);
    return {
      report: buildDeterministicRubricFallback(staticSummary),
      aiMode: 'static-fallback',
      warning: buildUserWarning(
        err,
        'שירות ה-AI החינמי אינו זמין כרגע (מכסה/תקשורת) — מוצג דו"ח ניתוח סטטי מלא.'
      ),
    };
  }
}

export async function generateQuizWithAI(staticSummary, files, userApiKey = '') {
  const cleanUserKey = typeof userApiKey === 'string' ? userApiKey.trim() : '';
  const fallbackAll = buildDeterministicQuizFallback(staticSummary, files);

  if (!cleanUserKey && !isAIConfigured()) {
    return {
      questions: fallbackAll,
      countsByLevel: { 1: 5, 2: 5, 3: 5, 4: 5, 5: 5 },
      aiMode: 'static-fallback',
      warning: 'מנוע ה-AI אינו מוגדר כרגע — הופקו 25 שאלות מובנות מותאמות לפרויקט. ניתן להזין מפתח Gemini חינמי זמני בכפתור "מפתח AI" למעלה.',
    };
  }

  const systemInstruction = `אתה בוחן בגרות מנוסה של משרד החינוך במדעי המחשב / הנדסת תוכנה ("תכנון ותכנות מערכות" — טלפונים חכמים 5 יח"ל, תשפ"ז), המכין תלמידים בבית ספר אורט חקלאי לבחינה בעל-פה.
צור בדיוק 25 שאלות פתוחות בעברית המבוססות ספציפית על הקוד, שמות המחלקות, הפונקציות, השדות, בסיס הנתונים וההרחבות של הפרויקט שהועלה!
חלוקה מחייבת: בדיוק 5 שאלות בכל אחד מ-5 המערכים (level1, level2, level3, level4, level5):
- level1 (5 שאלות): מבנה, ניווט, מסכים, AndroidManifest.xml, הרשאות ותפקידי קבצים.
- level2 (5 שאלות): אירועים, מאזינים, Intent/Bundle, מחזור חיים, תפריטים, דיאלוגים ואימות קלט.
- level3 (5 שאלות): בסיס נתונים (שמירה ושליפה), OOP (הורשה/הכלה/כימוס), מבני נתונים ונושאי סעיף 6.
- level4 (5 שאלות): ארכיטקטורה (MVC/MVVM), אסינכרוניות/UI Thread, מצבי קצה (ניתוק רשת/סיבוב מסך) והתיאוריה מאחורי ההרחבות/AI.
- level5 (5 שאלות): אתגרי בוחן בגרות — "מה יקרה אם נמחק/נשנה שורה ספציפית?", איתור באגים/קריסות, שינוי חי קטן ואימות הבנה עמוקה של קטעי קוד מורכבים.

הנחיות איכות:
- כתוב שאלות פתוחות בלבד (לא אמריקאיות!).
- התייחס בשם מדויק לקבצים, מחלקות ופונקציות מתוך הקוד המצורף.
- כל שדה relatedFile חייב להיות נתיב מדויק מרשימת הקבצים.
- לכל שאלה כתוב: רמז קצר (hint), תשובת מופת מקצועית ותמציתית (modelAnswer), ו-3 עד 4 נקודות מפתח שהבוחן מחפש (keyPoints).`;

  const fileNamesList = files.map((f) => f.path).join('\n');
  const formattedCode = formatFilesForPrompt(files, 52_000);

  const input = `שם הפרויקט: ${staticSummary.projectName}
חבילה: ${staticSummary.packageName}
שפות: ${staticSummary.languages.join(', ')}
מסכים: ${staticSummary.screenCount}
בסיס נתונים שזוהה: ${staticSummary.database.dbTypes.join(', ') || 'לא זוהה'}
סעיף 6: ${staticSummary.section6Detected.map((t) => t.name).join(', ') || 'אין'}
סעיף 9: ${staticSummary.section9Detected.map((t) => t.name).join(', ') || 'אין'}
סעיף 10: ${staticSummary.section10Detected.map((t) => t.name).join(', ') || 'אין'}

רשימת הקבצים:
${fileNamesList}

קוד הפרויקט:
${formattedCode}

החזר אובייקט JSON עם 5 המפתחות level1..level5, שבכל אחד מהם בדיוק 5 שאלות מותאמות אישית לפרויקט (סה"כ 25 שאלות).`;

  try {
    const { data, modelUsed } = await callStructuredJson({
      systemInstruction,
      input,
      schema: QUIZ_RESPONSE_SCHEMA,
      userApiKey: cleanUserKey,
    });

    const questions = [];
    const countsByLevel = {};

    for (const lvl of QUIZ_LEVELS) {
      const rawArr = Array.isArray(data?.[lvl.key]) ? data[lvl.key] : [];
      const fallbackForLevel = fallbackAll.filter((q) => q.level === lvl.level);
      const picked = [];

      for (let i = 0; i < 5; i++) {
        const aiItem = rawArr[i];
        if (aiItem && typeof aiItem.question === 'string' && aiItem.question.trim().length > 8) {
          picked.push({
            id: `q-${lvl.level}-${i + 1}`,
            number: (lvl.level - 1) * 5 + i + 1,
            level: lvl.level,
            levelTitle: lvl.shortLabel,
            question: aiItem.question.trim(),
            category: String(aiItem.category || lvl.shortLabel).slice(0, 80),
            rubricRef: String(aiItem.rubricRef || 'שליטה בקוד ותיאוריה').slice(0, 80),
            relatedFile: resolveFilePath(aiItem.relatedFile, files),
            codeSymbolOrLine: String(aiItem.codeSymbolOrLine || '').slice(0, 100),
            hint: String(aiItem.hint || 'עבור על הקובץ המקושר ובדוק את הקשר בין הפקדים ללוגיקה.'),
            modelAnswer: String(aiItem.modelAnswer || ''),
            keyPoints: Array.isArray(aiItem.keyPoints)
              ? aiItem.keyPoints.map((k) => String(k)).filter(Boolean).slice(0, 5)
              : [],
            modelUsed,
          });
        } else if (fallbackForLevel[i]) {
          picked.push({
            ...fallbackForLevel[i],
            id: `q-${lvl.level}-${i + 1}`,
            number: (lvl.level - 1) * 5 + i + 1,
          });
        }
      }

      countsByLevel[lvl.level] = picked.length;
      questions.push(...picked);
    }

    return { questions, countsByLevel, aiMode: 'gemini' };
  } catch (err) {
    console.warn('[generateQuizWithAI] falling back to deterministic quiz:', extractErrorCodeAndMessage(err).status);
    return {
      questions: fallbackAll,
      countsByLevel: { 1: 5, 2: 5, 3: 5, 4: 5, 5: 5 },
      aiMode: 'static-fallback',
      warning: buildUserWarning(
        err,
        'שירות ה-AI החינמי אינו זמין כרגע — הופק שאלון מותאם (25 שאלות) על בסיס סריקת הקוד.'
      ),
    };
  }
}

export function extractCodeIdentifiers(fileContent = '') {
  const names = new Set();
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

function buildLocalGradeFallback({ keyPoints, studentAnswer, relatedFile = '', fileContent = '' }) {
  const normalized = studentAnswer.toLowerCase();
  const words = normalized.split(/\s+/).filter((w) => w.length >= 2);
  const matchedPoints = [];
  const missingPoints = [];

  for (const kp of keyPoints) {
    const tokens = kp
      .toLowerCase()
      .replace(/[.,;:!?()״"'/]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    const hit = tokens.some((t) => {
      if (normalized.includes(t)) return true;
      // Match Hebrew prefix-insensitive 3-4 char stem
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
  const mentionedIds = [fileBase, ...identifiers]
    .filter((id) => id && id.length >= 4 && normalized.includes(id.toLowerCase()));
  const uniqueMentioned = [...new Set(mentionedIds)];

  const ratio = keyPoints.length > 0 ? matchedPoints.length / keyPoints.length : words.length >= 12 ? 0.7 : 0.4;
  const lengthBoost = words.length >= 22 ? 15 : words.length >= 10 ? 8 : 0;
  const codeRefBoost = Math.min(12, uniqueMentioned.length * 4);
  const score = Math.max(15, Math.min(96, Math.round(ratio * 73 + lengthBoost + codeRefBoost)));
  const verdict = score >= 85 ? 'excellent' : score >= 70 ? 'good' : score >= 45 ? 'partial' : 'needs_work';

  const idNote = uniqueMentioned.length > 0
    ? ` יפה שהתייחסת ישירות ל-${uniqueMentioned.slice(0, 3).join(', ')} בקוד.`
    : '';

  return {
    score,
    verdict,
    feedback: `התשובה נבדקה אוטומטית מול נקודות המפתח של השאלה ומונחי הקוד.${idNote} מומלץ להשוות אותה גם לתשובת המופת למטה.`,
    matchedPoints,
    missingPoints,
    examTip: 'בבגרות בע"פ כדאי לציין את שם המחלקה והפונקציה ולהראות לבוחן את השורות בקוד.',
  };
}

export async function gradeAnswerWithAI({
  question,
  modelAnswer,
  keyPoints,
  relatedFile,
  fileContent,
  studentAnswer,
  userApiKey = '',
}) {
  const cleanUserKey = typeof userApiKey === 'string' ? userApiKey.trim() : '';
  if (!cleanUserKey && !isAIConfigured()) {
    return {
      grade: buildLocalGradeFallback({ keyPoints, studentAnswer, relatedFile, fileContent }),
      aiMode: 'static-fallback',
      warning: 'מנוע ה-AI אינו מוגדר כרגע — בוצעה בדיקה מקומית מול נקודות המפתח.',
    };
  }

  const systemInstruction = `אתה בוחן בגרות מקצועי, הוגן ותומך במקצוע "תכנון ותכנות מערכות" (אנדרואיד 5 יח"ל, תשפ"ז) בבית ספר אורט חקלאי.
תפקידך לבדוק תשובה פתוחה של תלמיד בעברית לשאלת הכנה לבגרות, ביחס לקוד האמיתי שלו ולתשובת המופת.
- תן ציון מ-0 עד 100 לפי עומק ההבנה, דיוק טכני, והתייחסות לקוד ולמושגים (לא לפי אורך בלבד).
- סווג verdict: 85–100 = excellent, 70–84 = good, 45–69 = partial, 0–44 = needs_work.
- ציין נקודות טובות שהתלמיד קלע אליהן (matchedPoints), נקודות חסרות או לא מדויקות (missingPoints), משוב קצר ומעודד (feedback), וטיפ פרקטי אחד לניסוח מול הבוחן (examTip).`;

  const input = `שאלה: ${question}
קובץ מקושר: ${relatedFile || 'לא צוין'}
תשובת מופת: ${modelAnswer}
נקודות מפתח שהבוחן מחפש: ${JSON.stringify(keyPoints)}
${fileContent ? `\nקטע מהקובץ הרלוונטי (${relatedFile}):\n${fileContent.slice(0, 6000)}\n` : ''}
תשובת התלמיד לבדיקה:
"""
${studentAnswer}
"""`;

  try {
    const { data } = await callStructuredJson({
      systemInstruction,
      input,
      schema: GRADE_RESPONSE_SCHEMA,
      userApiKey: cleanUserKey,
    });

    const score = Math.max(0, Math.min(100, Math.round(Number(data.score) || 0)));
    const verdict =
      score >= 85 ? 'excellent' : score >= 70 ? 'good' : score >= 45 ? 'partial' : 'needs_work';

    return {
      grade: {
        score,
        verdict,
        feedback: String(data.feedback || ''),
        matchedPoints: Array.isArray(data.matchedPoints) ? data.matchedPoints.slice(0, 6) : [],
        missingPoints: Array.isArray(data.missingPoints) ? data.missingPoints.slice(0, 6) : [],
        examTip: String(data.examTip || ''),
      },
      aiMode: 'gemini',
    };
  } catch (err) {
    console.warn('[gradeAnswerWithAI] fallback:', extractErrorCodeAndMessage(err).status);
    return {
      grade: buildLocalGradeFallback({ keyPoints, studentAnswer, relatedFile, fileContent }),
      aiMode: 'static-fallback',
      warning: buildUserWarning(
        err,
        'בדיקת ה-AI אינה זמינה כרגע — הוחזר משוב מהיר לפי נקודות המפתח.'
      ),
    };
  }
}
