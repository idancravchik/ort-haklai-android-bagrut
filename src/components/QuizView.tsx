import { useMemo, useState } from 'react';
import type { AnswerGrade, ProjectFile, QuizQuestion } from '../types';
import { gradeAnswerInBrowserAI, isStaticHost } from '../utils/browserGemini';
import { runLocalAnswerGrading, safeFetchJson } from '../utils/clientFallback';
import { Icon } from './Icon';

interface QuizViewProps {
  questions: QuizQuestion[];
  files: ProjectFile[];
  aiMode: 'gemini' | 'static-fallback';
  warning: string | null;
  userApiKey: string;
  onOpenFile: (path: string) => void;
  onRegenerate: () => void;
  isRegenerating: boolean;
}

const LEVELS = [
  { level: 1, label: 'רמה 1 · מבנה וניווט' },
  { level: 2, label: 'רמה 2 · אירועים וזרימה' },
  { level: 3, label: 'רמה 3 · DB ו-OOP' },
  { level: 4, label: 'רמה 4 · תיאוריה והרחבות' },
  { level: 5, label: 'רמה 5 · אתגר בגרות' },
];

function verdictText(verdict: AnswerGrade['verdict']): string {
  switch (verdict) {
    case 'excellent':
      return 'תשובה מצוינת!';
    case 'good':
      return 'תשובה טובה מאוד';
    case 'partial':
      return 'חלקי — כדאי לחדד';
    case 'needs_work':
      return 'דורש חזרה';
  }
}

export function QuizView({
  questions,
  files,
  aiMode,
  warning,
  userApiKey,
  onOpenFile,
  onRegenerate,
  isRegenerating,
}: QuizViewProps) {
  const [selectedLevel, setSelectedLevel] = useState<number | 'all'>('all');
  const [showSummary, setShowSummary] = useState(false);

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [grades, setGrades] = useState<Record<string, AnswerGrade>>({});
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [gradeErrors, setGradeErrors] = useState<Record<string, string>>({});
  const [openHints, setOpenHints] = useState<Record<string, boolean>>({});
  const [openModels, setOpenModels] = useState<Record<string, boolean>>({});

  const visibleQuestions = useMemo(
    () =>
      selectedLevel === 'all'
        ? questions
        : questions.filter((q) => q.level === selectedLevel),
    [questions, selectedLevel]
  );

  const gradedValues = Object.values(grades);
  const totalGraded = gradedValues.length;
  const averageScore =
    totalGraded > 0
      ? Math.round(gradedValues.reduce((sum, g) => sum + g.score, 0) / totalGraded)
      : null;

  const levelStats = useMemo(() => {
    return LEVELS.map((lvl) => {
      const qs = questions.filter((q) => q.level === lvl.level);
      const graded = qs.map((q) => grades[q.id]).filter(Boolean) as AnswerGrade[];
      const avg =
        graded.length > 0
          ? Math.round(graded.reduce((s, g) => s + g.score, 0) / graded.length)
          : null;
      return { ...lvl, total: qs.length, answered: graded.length, avg };
    });
  }, [questions, grades]);

  const handleGrade = async (q: QuizQuestion) => {
    const studentAnswer = (answers[q.id] || '').trim();
    if (!studentAnswer) {
      setGradeErrors((prev) => ({
        ...prev,
        [q.id]: 'יש לכתוב תשובה לפני השליחה לבדיקה.',
      }));
      return;
    }

    setGradeErrors((prev) => ({ ...prev, [q.id]: '' }));
    setGradingId(q.id);

    const matchedFile = files.find((f) => f.path === q.relatedFile);
    const activeKey = userApiKey.trim();

    try {
      if (isStaticHost()) {
        if (activeKey) {
          const grade = await gradeAnswerInBrowserAI({
            question: q.question,
            modelAnswer: q.modelAnswer,
            keyPoints: q.keyPoints,
            relatedFile: q.relatedFile,
            fileContent: matchedFile?.content || '',
            studentAnswer,
            userApiKey: activeKey,
          });
          setGrades((prev) => ({ ...prev, [q.id]: grade }));
          return;
        }
        const localGrade = runLocalAnswerGrading({
          keyPoints: q.keyPoints,
          studentAnswer,
          relatedFile: q.relatedFile,
          fileContent: matchedFile?.content || '',
        });
        setGrades((prev) => ({ ...prev, [q.id]: localGrade }));
        return;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (activeKey) headers['X-User-Gemini-Key'] = activeKey;

      const data = await safeFetchJson<{ grade: AnswerGrade }>('/api/grade-answer', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          question: q.question,
          modelAnswer: q.modelAnswer,
          keyPoints: q.keyPoints,
          relatedFile: q.relatedFile,
          fileContent: matchedFile?.content || '',
          studentAnswer,
        }),
      });
      setGrades((prev) => ({ ...prev, [q.id]: data.grade }));
    } catch {
      if (activeKey) {
        try {
          const grade = await gradeAnswerInBrowserAI({
            question: q.question,
            modelAnswer: q.modelAnswer,
            keyPoints: q.keyPoints,
            relatedFile: q.relatedFile,
            fileContent: matchedFile?.content || '',
            studentAnswer,
            userApiKey: activeKey,
          });
          setGrades((prev) => ({ ...prev, [q.id]: grade }));
          return;
        } catch {
          // fall through to local grading
        }
      }
      const localGrade = runLocalAnswerGrading({
        keyPoints: q.keyPoints,
        studentAnswer,
        relatedFile: q.relatedFile,
        fileContent: matchedFile?.content || '',
      });
      setGrades((prev) => ({ ...prev, [q.id]: localGrade }));
    } finally {
      setGradingId(null);
    }
  };

  return (
    <div id="panel-quiz" role="tabpanel" aria-labelledby="tab-quiz">
      {warning && (
        <div className="banner info" role="status">
          <Icon name="info" size={19} />
          <span>{warning}</span>
        </div>
      )}

      {/* Header & progress */}
      <div className="quiz-header-card">
        <div className="quiz-header-top">
          <div className="quiz-stats-group">
            <div className="quiz-stat">
              <strong>
                {totalGraded} / {questions.length}
              </strong>
              <span>שאלות שנבדקו</span>
            </div>
            <div className="quiz-stat">
              <strong>{averageScore !== null ? `${averageScore}` : '—'}</strong>
              <span>ממוצע ציונים</span>
            </div>
            <span className={`status-pill ${aiMode === 'gemini' ? 'pass' : 'manual'}`}>
              <Icon name="auto_awesome" size={14} />
              {aiMode === 'gemini' ? '25 שאלות מותאמות ב-AI' : '25 שאלות מבוססות סריקת קוד'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-outlined btn-sm"
              aria-pressed={showSummary}
              onClick={() => setShowSummary((v) => !v)}
            >
              <Icon name="analytics" size={17} />
              {showSummary ? 'חזרה לשאלות' : 'סיכום מוכנות לפי רמות'}
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={onRegenerate}
              disabled={isRegenerating}
            >
              <Icon name="refresh" size={17} />
              הפק שאלות חדשות
            </button>
          </div>
        </div>

        <div
          className="progress-track"
          role="progressbar"
          aria-valuenow={totalGraded}
          aria-valuemin={0}
          aria-valuemax={questions.length}
          aria-label="התקדמות בשאלון"
        >
          <div
            className="progress-fill green"
            style={{ width: `${questions.length ? (totalGraded / questions.length) * 100 : 0}%` }}
          />
        </div>
      </div>

      {/* Readiness Summary Panel */}
      {showSummary && (
        <section className="panel-card" aria-labelledby="readiness-summary-heading">
          <h3 id="readiness-summary-heading">
            <Icon name="trending_up" size={22} style={{ color: 'var(--green)' }} />
            סיכום מוכנות לבגרות לפי 5 רמות קושי
          </h3>
          <div className="summary-levels-grid">
            {levelStats.map((st) => (
              <div key={st.level} className="summary-level-row">
                <div>
                  <span className={`level-badge l${st.level}`}>{st.label}</span>
                </div>
                <div>
                  <div className="progress-track" style={{ marginTop: 0 }}>
                    <div
                      className={`progress-fill ${st.avg !== null && st.avg >= 70 ? 'green' : ''}`}
                      style={{ width: `${st.total ? (st.answered / st.total) * 100 : 0}%` }}
                    />
                  </div>
                </div>
                <div style={{ textAlign: 'left', fontSize: '0.88rem', fontWeight: 600 }}>
                  {st.answered}/{st.total} · {st.avg !== null ? `ממוצע ${st.avg}` : 'טרם נבדק'}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filter pills */}
      <div className="filter-pills" role="group" aria-label="סינון שאלות לפי דרגת קושי">
        <button
          type="button"
          className={`filter-pill ${selectedLevel === 'all' ? 'active' : ''}`}
          aria-pressed={selectedLevel === 'all'}
          onClick={() => setSelectedLevel('all')}
        >
          הכל
          <span className="pill-count">{questions.length}</span>
        </button>
        {levelStats.map((st) => (
          <button
            key={st.level}
            type="button"
            className={`filter-pill ${selectedLevel === st.level ? 'active' : ''}`}
            aria-pressed={selectedLevel === st.level}
            onClick={() => setSelectedLevel(st.level)}
          >
            {st.label}
            <span className="pill-count">
              {st.answered}/{st.total}
            </span>
          </button>
        ))}
      </div>

      {/* Question Cards */}
      <div className="quiz-questions-list">
        {visibleQuestions.map((q) => {
          const grade = grades[q.id];
          const isGrading = gradingId === q.id;
          const shortFile = q.relatedFile?.split('/').pop() || q.relatedFile;
          const hintOpen = Boolean(openHints[q.id]);
          const modelOpen = Boolean(openModels[q.id]);

          return (
            <article key={q.id} className="question-card" id={`question-${q.number}`}>
              <div className="question-top">
                <div className="question-badges">
                  <span className={`level-badge l${q.level}`}>
                    שאלה {q.number} מתוך {questions.length} · רמה {q.level}
                  </span>
                  <span className="status-pill manual">{q.category}</span>
                </div>
                <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', fontWeight: 500 }}>
                  {q.rubricRef}
                </span>
              </div>

              <p className="question-text">{q.question}</p>

              <div className="question-ref-row">
                {q.relatedFile && (
                  <button
                    type="button"
                    className="file-chip"
                    onClick={() => onOpenFile(q.relatedFile)}
                  >
                    <Icon name="code" size={14} />
                    צפה בקוד: {shortFile}
                  </button>
                )}
                {q.codeSymbolOrLine && <span className="symbol-tag">{q.codeSymbolOrLine}</span>}
              </div>

              <label htmlFor={`answer-${q.id}`} className="answer-label">
                התשובה שלך (כמו בהסבר בע״פ לבוחן):
              </label>
              <textarea
                id={`answer-${q.id}`}
                className="answer-textarea"
                placeholder="הסבר במילים שלך והתייחס לשמות המחלקות, הפונקציות והלוגיקה בפרויקט..."
                value={answers[q.id] || ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
              />

              {gradeErrors[q.id] && (
                <div className="banner error" role="alert" style={{ marginTop: 10, marginBottom: 0 }}>
                  <Icon name="error" size={18} />
                  <span>{gradeErrors[q.id]}</span>
                </div>
              )}

              <div className="question-actions">
                <button
                  type="button"
                  id={`grade-btn-${q.number}`}
                  className="btn btn-primary btn-sm"
                  disabled={isGrading}
                  onClick={() => handleGrade(q)}
                >
                  <Icon name={isGrading ? 'hourglass_top' : 'auto_awesome'} size={17} />
                  {isGrading ? 'בודק תשובה…' : 'בדוק תשובה עם AI'}
                </button>

                <button
                  type="button"
                  className="btn btn-outlined btn-sm"
                  aria-expanded={hintOpen}
                  onClick={() => setOpenHints((p) => ({ ...p, [q.id]: !p[q.id] }))}
                >
                  <Icon name="lightbulb" size={17} />
                  {hintOpen ? 'הסתר רמז' : 'רמז'}
                </button>

                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  aria-expanded={modelOpen}
                  onClick={() => setOpenModels((p) => ({ ...p, [q.id]: !p[q.id] }))}
                >
                  <Icon name="menu_book" size={17} />
                  {modelOpen ? 'הסתר תשובת מופת' : 'תשובת מופת ונקודות בוחן'}
                </button>
              </div>

              {hintOpen && (
                <div className="disclosure-box hint">
                  <strong>רמז:</strong> {q.hint}
                </div>
              )}

              {modelOpen && (
                <div className="disclosure-box model-answer">
                  <h4>תשובת מופת מומלצת:</h4>
                  <p style={{ margin: 0 }}>{q.modelAnswer}</p>
                  {q.keyPoints.length > 0 && (
                    <>
                      <h4 style={{ marginTop: 10 }}>נקודות מפתח שהבוחן מחפש:</h4>
                      <ul>
                        {q.keyPoints.map((kp, i) => (
                          <li key={i}>{kp}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              {grade && (
                <div className={`grade-panel ${grade.verdict}`} aria-live="polite">
                  <div className="grade-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="grade-score">{grade.score} / 100</span>
                      <span className={`status-pill ${grade.verdict}`}>
                        {verdictText(grade.verdict)}
                      </span>
                    </div>
                  </div>
                  <p style={{ margin: '0 0 8px', fontSize: '0.94rem' }}>{grade.feedback}</p>

                  {(grade.matchedPoints.length > 0 || grade.missingPoints.length > 0) && (
                    <div className="grade-columns">
                      <div className="grade-col good-points">
                        <strong>
                          <Icon name="check_circle" size={16} />
                          נקודות שציינת היטב
                        </strong>
                        {grade.matchedPoints.length === 0 ? (
                          <span>—</span>
                        ) : (
                          <ul>
                            {grade.matchedPoints.map((p, i) => (
                              <li key={i}>{p}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="grade-col missing-points">
                        <strong>
                          <Icon name="add_circle" size={16} />
                          נקודות שכדאי להוסיף
                        </strong>
                        {grade.missingPoints.length === 0 ? (
                          <span>כל הכבוד — כיסית את כל הנקודות!</span>
                        ) : (
                          <ul>
                            {grade.missingPoints.map((p, i) => (
                              <li key={i}>{p}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}

                  {grade.examTip && (
                    <div className="exam-tip">
                      <Icon name="school" size={17} />
                      <span>
                        <strong>טיפ לבגרות בע״פ:</strong> {grade.examTip}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
