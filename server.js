import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeProjectStatic } from './lib/staticAnalyzer.js';
import {
  PRIMARY_MODEL,
  analyzeRubricWithAI,
  generateQuizWithAI,
  gradeAnswerWithAI,
  isAIConfigured,
} from './lib/geminiClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use(express.json({ limit: '6mb' }));

function sanitizeIncomingFiles(rawFiles) {
  if (!Array.isArray(rawFiles)) return [];
  const safe = [];
  let totalChars = 0;
  const MAX_FILES = 140;
  const MAX_TOTAL_CHARS = 180_000;
  const MAX_FILE_CHARS = 24_000;

  for (const entry of rawFiles) {
    if (!entry || typeof entry.path !== 'string' || typeof entry.content !== 'string') continue;
    const cleanPath = entry.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      !cleanPath ||
      cleanPath.includes('..') ||
      cleanPath.includes('\0') ||
      cleanPath.length > 300
    ) {
      continue;
    }
    const content = entry.content.slice(0, MAX_FILE_CHARS);
    if (totalChars + content.length > MAX_TOTAL_CHARS && safe.length >= 10) break;
    safe.push({ path: cleanPath, content });
    totalChars += content.length;
    if (safe.length >= MAX_FILES) break;
  }
  return safe;
}

function sanitizeAssetList(rawAssets) {
  if (!Array.isArray(rawAssets)) return [];
  return rawAssets
    .filter((item) => typeof item === 'string' && !item.includes('..') && item.length <= 240)
    .slice(0, 120);
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: isAIConfigured(),
    model: PRIMARY_MODEL,
    stateless: true,
  });
});

function extractUserApiKey(req) {
  const raw = req.headers['x-user-gemini-key'];
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 200);
}

app.post('/api/analyze-rubric', async (req, res) => {
  try {
    const userApiKey = extractUserApiKey(req);
    const projectName =
      typeof req.body?.projectName === 'string'
        ? req.body.projectName.trim().slice(0, 120) || 'AndroidProject'
        : 'AndroidProject';
    const files = sanitizeIncomingFiles(req.body?.files);
    const assetList = sanitizeAssetList(req.body?.assetList);

    if (files.length === 0) {
      return res.status(400).json({ error: 'לא התקבלו קבצי מקור תקינים לניתוח.' });
    }

    const staticSummary = analyzeProjectStatic(files, assetList, projectName);
    const { report, aiMode, warning } = await analyzeRubricWithAI(staticSummary, files, userApiKey);

    res.json({
      staticSummary,
      report,
      aiMode,
      warning: warning || null,
    });
  } catch (err) {
    console.error('[analyze-rubric] unexpected error:', err?.message || err);
    res.status(500).json({ error: 'אירעה שגיאה בלתי צפויה בעת ניתוח המחוון.' });
  }
});

app.post('/api/generate-quiz', async (req, res) => {
  try {
    const userApiKey = extractUserApiKey(req);
    const projectName =
      typeof req.body?.projectName === 'string'
        ? req.body.projectName.trim().slice(0, 120) || 'AndroidProject'
        : 'AndroidProject';
    const files = sanitizeIncomingFiles(req.body?.files);
    const assetList = sanitizeAssetList(req.body?.assetList);

    if (files.length === 0) {
      return res.status(400).json({ error: 'לא התקבלו קבצי מקור תקינים ליצירת שאלון.' });
    }

    const staticSummary = analyzeProjectStatic(files, assetList, projectName);
    const { questions, countsByLevel, aiMode, warning } = await generateQuizWithAI(
      staticSummary,
      files,
      userApiKey
    );

    res.json({
      questions,
      countsByLevel,
      totalQuestions: questions.length,
      aiMode,
      warning: warning || null,
    });
  } catch (err) {
    console.error('[generate-quiz] unexpected error:', err?.message || err);
    res.status(500).json({ error: 'אירעה שגיאה בלתי צפויה בעת יצירת השאלון.' });
  }
});

app.post('/api/grade-answer', async (req, res) => {
  try {
    const userApiKey = extractUserApiKey(req);
    const question = String(req.body?.question || '').slice(0, 1500);
    const modelAnswer = String(req.body?.modelAnswer || '').slice(0, 2000);
    const keyPoints = Array.isArray(req.body?.keyPoints)
      ? req.body.keyPoints.map((k) => String(k).slice(0, 300)).slice(0, 8)
      : [];
    const relatedFile = String(req.body?.relatedFile || '').slice(0, 250);
    const fileContent = String(req.body?.fileContent || '').slice(0, 12000);
    const studentAnswer = String(req.body?.studentAnswer || '').trim().slice(0, 4000);

    if (!question || !studentAnswer) {
      return res.status(400).json({ error: 'יש להזין תשובה לפני שליחה לבדיקה.' });
    }

    const { grade, aiMode, warning } = await gradeAnswerWithAI({
      question,
      modelAnswer,
      keyPoints,
      relatedFile,
      fileContent,
      studentAnswer,
      userApiKey,
    });

    res.json({ grade, aiMode, warning: warning || null });
  } catch (err) {
    console.error('[grade-answer] unexpected error:', err?.message || err);
    res.status(500).json({ error: 'אירעה שגיאה בעת בדיקת התשובה.' });
  }
});

// Serve built frontend statically
const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir, { maxAge: 0 }));

// SPA fallback for Express 5 (named wildcard)
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
