import { useState } from 'react';
import type { RubricReport, RubricStatus } from '../types';
import { Icon } from './Icon';

interface RubricViewProps {
  report: RubricReport;
  aiMode: 'gemini' | 'static-fallback';
  warning: string | null;
  onOpenFile: (path: string) => void;
  onReanalyze: () => void;
  isReanalyzing: boolean;
}

const EXAM_CHECKLIST = [
  {
    id: 'run_live',
    category: 'חלק ב׳ — הרצה חיה',
    title: 'האפליקציה רצה חי ללא קריסות (אמולטור / טלפון חכם)',
    detail: 'לא ניתן להציג סרטון או מצגת במקום הרצה. מומלץ לשמור קובץ APK מוכן לגיבוי.',
  },
  {
    id: 'end_to_end',
    category: 'חלק ב׳ — תהליך שלם (10%)',
    title: 'הדגמת תהליך שלם מקצה לקצה כולל שמירה וטעינת נתונים',
    detail: 'נדרשת הוכחת יכולת עובדת כולל שמירה וטעינה אמיתית מ-DB.',
  },
  {
    id: 'book_appearance',
    category: 'חלק א׳ — מראה התיק (15% מתוך 20%)',
    title: 'ספר פרויקט מעומד לפי התבנית',
    detail: 'שער פתיחה, תוכן עניינים מקושר, גופן אחיד, כותרות, מספרי עמודים ושוליים אחידים.',
  },
  {
    id: 'book_content',
    category: 'חלק א׳ — תוכן התיק (85% מתוך 20%)',
    title: 'פרקי החובה בתיק (ארכיטקטורה, מימוש, DB, מדריך למשתמש ורפלקציה)',
    detail: 'דיאגרמת מסכים וצילומי מסך, תרשימי מחלקות וזרימה, תיאור הטבלאות וסיכום אישי מעמיק.',
  },
  {
    id: 'code_appendix',
    category: 'חלק א׳ — נספח קוד (10% מהתיק)',
    title: 'תדפיס קוד מלא ומתועד כטקסט (לא כתמונה!)',
    detail: 'כולל סימון ברור ומודגש של כל קטע קוד שנלקח מהרשת או נוצר בעזרת כלי AI.',
  },
  {
    id: 'originality',
    category: 'סעיף 17 — מקוריות בכיתה',
    title: 'הפרויקט שונה מהותית מפרויקטים אחרים בכיתה',
    detail: 'דמיון בקוד, במחלקות או בנושא בין תלמידים מוריד מרמת הפרויקט ומהציון.',
  },
];

const PART_B_WEIGHTS = [
  { label: 'הצגה ושליטה בפרויקט', weight: '10%' },
  { label: 'פרויקט עובד מקצה לקצה', weight: '10%' },
  { label: 'אחסון וטיפול בבסיס נתונים', weight: '10%' },
  { label: 'שימוש בנושאי סעיף 6', weight: '10%' },
  { label: 'שליטה בקוד וניווט בו', weight: '25%' },
  { label: 'שליטה בחומר התיאורטי', weight: '15%' },
  { label: 'הרחבה ראשונה', weight: '10%' },
  { label: 'הרחבה שנייה', weight: '10%' },
  { label: 'בונוס (עד תקרה 100)', weight: '+10%' },
];

function statusLabel(status: RubricStatus | 'strong' | 'moderate' | 'weak'): string {
  switch (status) {
    case 'pass':
      return 'עומד';
    case 'partial':
      return 'חלקי';
    case 'fail':
      return 'חסר';
    case 'manual':
      return 'לבדיקה בבחינה';
    case 'strong':
      return 'חזק';
    case 'moderate':
      return 'בינוני';
    case 'weak':
      return 'דרוש שיפור';
  }
}

function FileChips({ files, onOpenFile }: { files: string[]; onOpenFile: (p: string) => void }) {
  if (!files || files.length === 0) return null;
  return (
    <div className="file-chips">
      {files.map((file) => {
        const shortName = file.split('/').pop() || file;
        return (
          <button
            key={file}
            type="button"
            className="file-chip"
            onClick={() => onOpenFile(file)}
            aria-label={`פתח את הקובץ ${shortName}`}
          >
            <Icon name="code" size={14} />
            {shortName}
          </button>
        );
      })}
    </div>
  );
}

export function RubricView({
  report,
  aiMode,
  warning,
  onOpenFile,
  onReanalyze,
  isReanalyzing,
}: RubricViewProps) {
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});

  const mandatoryPassedCount = report.mandatoryGate.filter(
    (m) => m.status === 'pass' || m.status === 'manual'
  ).length;
  const s9Count = report.section8Advanced.section9Topics.filter((t) => t.status === 'pass').length;
  const s10Count = report.section8Advanced.section10Topics.filter((t) => t.status === 'pass').length;
  const s10Effective = s10Count + report.section8Advanced.remoteDbBonusCredits;

  const verdictIcon =
    report.verdict === 'pass_5_units'
      ? 'verified'
      : report.verdict === 'risk_3_units'
      ? 'warning'
      : 'cancel';

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div id="panel-rubric" role="tabpanel" aria-labelledby="tab-rubric">
      {warning && (
        <div className="banner info" role="status">
          <Icon name="info" size={19} />
          <span>{warning}</span>
        </div>
      )}

      {/* Verdict Banner */}
      <div className={`verdict-card ${report.verdict}`}>
        <div className="verdict-top">
          <div>
            <div className="verdict-heading">
              <Icon name={verdictIcon} size={32} />
              <h2>{report.verdictTitle}</h2>
            </div>
            <p className="verdict-summary">{report.overallSummary}</p>
            <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className={`status-pill ${aiMode === 'gemini' ? 'manual' : 'pass'}`}>
                <Icon name="auto_awesome" size={14} />
                {aiMode === 'gemini' ? 'ניתוח משולב: סריקת קוד + AI' : 'ניתוח מובנה של הקוד'}
              </span>
            </div>
          </div>

          <div className="verdict-actions">
            <button type="button" className="btn btn-outlined btn-sm" onClick={() => window.print()}>
              <Icon name="print" size={17} />
              הדפסה / PDF
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={onReanalyze}
              disabled={isReanalyzing}
            >
              <Icon name="refresh" size={17} />
              נתח מחדש
            </button>
          </div>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="metrics-strip">
        <div className="metric-box">
          <div className="metric-label">דרישות חובה (1–4)</div>
          <div className="metric-value">{mandatoryPassedCount} / 4</div>
          <div className="metric-sub">תנאי סף למניעת פסילה</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">סעיף 6 (ליבה + חלופת AI)</div>
          <div className="metric-value">
            {report.section6Core.effectiveCountWithAI} / {report.section6Core.requiredCount}
          </div>
          <div className="metric-sub">
            {report.section5AI.countsAsSection6
              ? `${report.section6Core.passedCount} מסעיף 6 + 1 מסעיף 5`
              : `${report.section6Core.passedCount} נושאים מאומתים`}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">בסיס נתונים (סעיף 7)</div>
          <div className="metric-value">
            {report.section7Database.status === 'pass'
              ? 'תקין'
              : report.section7Database.status === 'partial'
              ? 'חלקי'
              : 'חסר'}
          </div>
          <div className="metric-sub">
            {report.section7Database.grantsTwoSection10Credits
              ? 'מרוחק סינכרוני · +2 לסעיף 10'
              : report.section7Database.dbType}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">הרחבות (סעיפים 9 + 10)</div>
          <div className="metric-value">
            {s9Count} + {s10Effective}
          </div>
          <div className="metric-sub">
            {report.section8Advanced.optionMet === 'option1'
              ? 'עומד באפשרות 1 (3+ מסעיף 9)'
              : report.section8Advanced.optionMet === 'option2'
              ? 'עומד באפשרות 2 (2+ מסעיף 9 ו-2+ מ-10)'
              : 'דרושות הרחבות נוספות'}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">הערכת מוכנות קוד (אינדיקטיבית)</div>
          <div className="metric-value">{report.estimatedCodeReadinessScore}</div>
          <div className="metric-sub">
            פוטנציאל בונוס: עד +{report.bonusPotential.estimatedPoints} נק׳
          </div>
        </div>
      </div>

      {/* Collapsible Rubric Sections (<details>/<summary>, no headings inside <summary>) */}
      <div className="rubric-accordion" aria-label="פירוט סעיפי מחוון משרד החינוך">
        <details className="rubric-details" open>
          <summary className="rubric-summary">
            <span>דרישות חובה בפרויקט (סעיפים 1–4)</span>
            <span className="summary-spacer" />
            <span className={`status-pill ${mandatoryPassedCount === 4 ? 'pass' : 'fail'}`}>
              {mandatoryPassedCount} / 4
            </span>
          </summary>
          <div className="rubric-body">
            {report.mandatoryGate.map((item) => (
              <div key={item.id} className="rubric-row">
                <div className="rubric-row-head">
                  <span className="rubric-row-title">
                    {item.id}. {item.title}
                  </span>
                  <span className={`status-pill ${item.status}`}>{statusLabel(item.status)}</span>
                </div>
                <p className="rubric-row-desc">{item.explanation}</p>
                <FileChips files={item.evidenceFiles} onOpenFile={onOpenFile} />
              </div>
            ))}
          </div>
        </details>

        <details className="rubric-details" open>
          <summary className="rubric-summary">
            <span>סעיף 5 — בינה מלאכותית (4 נתיבים)</span>
            <span className="summary-spacer" />
            <span className={`status-pill ${report.section5AI.detected ? report.section5AI.status : 'manual'}`}>
              {report.section5AI.detected
                ? report.section5AI.countsAsSection6
                  ? 'זוהה · מחליף נושא מ-6'
                  : 'זוהה חלקית'
                : 'אופציונלי בתשפ״ז'}
            </span>
          </summary>
          <div className="rubric-body">
            <div className="rubric-row">
              <div className="rubric-row-head">
                <span className="rubric-row-title">
                  {report.section5AI.validTrack || 'לא זוהה נתיב AI בפרויקט'}
                </span>
                <span className={`status-pill ${report.section5AI.detected ? report.section5AI.status : 'manual'}`}>
                  {report.section5AI.detected ? statusLabel(report.section5AI.status) : 'לא מומש'}
                </span>
              </div>
              <p className="rubric-row-desc">{report.section5AI.explanation}</p>
              <div className="rubric-row-note">
                <Icon name="event_upcoming" size={16} />
                {report.section5AI.futureNote2027_2028}
              </div>
              <FileChips files={report.section5AI.evidenceFiles} onOpenFile={onOpenFile} />
            </div>
          </div>
        </details>

        <details className="rubric-details" open>
          <summary className="rubric-summary">
            <span>סעיף 6 — נושאי ליבה (חובה לפחות 2 נושאים)</span>
            <span className="summary-spacer" />
            <span className={`status-pill ${report.section6Core.status}`}>
              {report.section6Core.effectiveCountWithAI} / 2
            </span>
          </summary>
          <div className="rubric-body">
            {report.section6Core.detectedTopics.length === 0 ? (
              <p className="rubric-row-desc">
                לא זוהו נושאים מסעיף 6 (כגון RecyclerView, WorkManager, Service משמעותי, DB עם יחסים מורכבים, ContentProvider או MVVM).
              </p>
            ) : (
              report.section6Core.detectedTopics.map((topic) => (
                <div key={`${topic.topicNumber}-${topic.name}`} className="rubric-row">
                  <div className="rubric-row-head">
                    <span className="rubric-row-title">
                      6.{topic.topicNumber} — {topic.name}
                    </span>
                    <span className={`status-pill ${topic.status}`}>{statusLabel(topic.status)}</span>
                  </div>
                  <p className="rubric-row-desc">{topic.explanation}</p>
                  {topic.note && (
                    <div className="rubric-row-note">
                      <Icon name="info" size={16} />
                      {topic.note}
                    </div>
                  )}
                  <FileChips files={topic.evidenceFiles} onOpenFile={onOpenFile} />
                </div>
              ))
            )}
          </div>
        </details>

        <details className="rubric-details" open>
          <summary className="rubric-summary">
            <span>סעיף 7 — אחסון וטיפול בבסיס נתונים</span>
            <span className="summary-spacer" />
            <span className={`status-pill ${report.section7Database.status}`}>
              {statusLabel(report.section7Database.status)}
            </span>
          </summary>
          <div className="rubric-body">
            <div className="rubric-row">
              <div className="rubric-row-head">
                <span className="rubric-row-title">{report.section7Database.dbType}</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className={`status-pill ${report.section7Database.hasRead ? 'pass' : 'fail'}`}>
                    קריאה: {report.section7Database.hasRead ? 'כן' : 'לא'}
                  </span>
                  <span className={`status-pill ${report.section7Database.hasWrite ? 'pass' : 'fail'}`}>
                    כתיבה: {report.section7Database.hasWrite ? 'כן' : 'לא'}
                  </span>
                  {report.section7Database.grantsTwoSection10Credits && (
                    <span className="status-pill pass">+2 זיכוי אוטומטי לסעיף 10</span>
                  )}
                </div>
              </div>
              <p className="rubric-row-desc">{report.section7Database.explanation}</p>
              <FileChips files={report.section7Database.evidenceFiles} onOpenFile={onOpenFile} />
            </div>
          </div>
        </details>

        <details className="rubric-details" open>
          <summary className="rubric-summary">
            <span>סעיפים 8, 9 ו-10 — נושאים מתקדמים והרחבות</span>
            <span className="summary-spacer" />
            <span className={`status-pill ${report.section8Advanced.status}`}>
              9: {s9Count} · 10: {s10Effective}
            </span>
          </summary>
          <div className="rubric-body">
            <p className="rubric-row-desc" style={{ marginBottom: 14 }}>
              {report.section8Advanced.explanation}
            </p>
            <div className="rubric-row">
              <div className="rubric-row-head">
                <span className="rubric-row-title">סעיף 9 — הרחבות מתקדמות ({s9Count})</span>
              </div>
              {report.section8Advanced.section9Topics.length === 0 ? (
                <p className="rubric-row-desc">לא זוהו נושאים מסעיף 9.</p>
              ) : (
                report.section8Advanced.section9Topics.map((t) => (
                  <div key={`s9-${t.topicNumber}-${t.name}`} style={{ marginBottom: 12 }}>
                    <div className="rubric-row-head">
                      <span style={{ fontWeight: 600, fontSize: '0.92rem' }}>
                        9.{t.topicNumber} — {t.name}
                      </span>
                      <span className={`status-pill ${t.status}`}>{statusLabel(t.status)}</span>
                    </div>
                    <p className="rubric-row-desc">{t.explanation}</p>
                    <FileChips files={t.evidenceFiles} onOpenFile={onOpenFile} />
                  </div>
                ))
              )}
            </div>

            <div className="rubric-row">
              <div className="rubric-row-head">
                <span className="rubric-row-title">
                  סעיף 10 — הרחבות משלימות ({s10Count} בקוד
                  {report.section8Advanced.remoteDbBonusCredits > 0
                    ? ` + ${report.section8Advanced.remoteDbBonusCredits} זיכוי מ-DB מרוחק`
                    : ''}
                  )
                </span>
              </div>
              {report.section8Advanced.section10Topics.length === 0 ? (
                <p className="rubric-row-desc">
                  לא זוהו נושאים ישירים מסעיף 10 בקוד
                  {report.section8Advanced.remoteDbBonusCredits > 0
                    ? ' (אך קיים זיכוי של 2 נושאים בזכות DB מרוחק סינכרוני בסעיף 7).'
                    : '.'}
                </p>
              ) : (
                report.section8Advanced.section10Topics.map((t) => (
                  <div key={`s10-${t.topicNumber}-${t.name}`} style={{ marginBottom: 12 }}>
                    <div className="rubric-row-head">
                      <span style={{ fontWeight: 600, fontSize: '0.92rem' }}>
                        10.{t.topicNumber} — {t.name}
                      </span>
                      <span className={`status-pill ${t.status}`}>{statusLabel(t.status)}</span>
                    </div>
                    <p className="rubric-row-desc">{t.explanation}</p>
                    <FileChips files={t.evidenceFiles} onOpenFile={onOpenFile} />
                  </div>
                ))
              )}
            </div>
          </div>
        </details>

        <details className="rubric-details">
          <summary className="rubric-summary">
            <span>מדדי הערכה ואיכות (סעיפים 11–16) ופוטנציאל בונוס</span>
            <span className="summary-spacer" />
            <span className="status-pill manual">עד +{report.bonusPotential.estimatedPoints} בונוס</span>
          </summary>
          <div className="rubric-body">
            {report.qualityMetrics.map((m) => (
              <div key={m.id} className="rubric-row">
                <div className="rubric-row-head">
                  <span className="rubric-row-title">
                    {m.id}. {m.title}
                  </span>
                  <span className={`status-pill ${m.rating}`}>{statusLabel(m.rating)}</span>
                </div>
                <p className="rubric-row-desc">{m.explanation}</p>
                <FileChips files={m.evidenceFiles} onOpenFile={onOpenFile} />
              </div>
            ))}
            <div className="rubric-row">
              <div className="rubric-row-head">
                <span className="rubric-row-title">פוטנציאל בונוס (עד 10 נקודות, תקרת ציון 100)</span>
                <span className={`status-pill ${report.bonusPotential.eligible ? 'pass' : 'manual'}`}>
                  {report.bonusPotential.eligible
                    ? `זכאי להערכה (+${report.bonusPotential.estimatedPoints})`
                    : 'נדרשת העמקה נוספת'}
                </span>
              </div>
              <p className="rubric-row-desc">{report.bonusPotential.reason}</p>
            </div>
          </div>
        </details>
      </div>

      {report.actionItems.length > 0 && (
        <section className="panel-card" aria-labelledby="actions-heading">
          <h3 id="actions-heading">
            <Icon name="tips_and_updates" size={22} style={{ color: 'var(--blue)' }} />
            המלצות ממוקדות לשיפור לפני ההגשה
          </h3>
          <div className="action-list">
            {report.actionItems.map((item, idx) => (
              <div key={`${item.title}-${idx}`} className="action-item">
                <span
                  className={`status-pill ${
                    item.priority === 'critical'
                      ? 'fail'
                      : item.priority === 'important'
                      ? 'partial'
                      : 'manual'
                  }`}
                >
                  {item.priority === 'critical'
                    ? 'קריטי'
                    : item.priority === 'important'
                    ? 'חשוב'
                    : 'בונוס'}
                </span>
                <div>
                  <strong>
                    {item.title}{' '}
                    <span style={{ color: 'var(--ink-secondary)', fontWeight: 500, fontSize: '0.84rem' }}>
                      ({item.rubricRef})
                    </span>
                  </strong>
                  <p>{item.description}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="panel-card" aria-labelledby="checklist-heading">
        <h3 id="checklist-heading">
          <Icon name="checklist" size={22} style={{ color: 'var(--green)' }} />
          צ׳קליסט ליום הבחינה (דרישות שמעבר לקוד בלבד)
        </h3>
        <div className="checklist">
          {EXAM_CHECKLIST.map((item) => {
            const checked = Boolean(checkedIds[item.id]);
            return (
              <label key={item.id} className={`checklist-item ${checked ? 'checked' : ''}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleCheck(item.id)}
                />
                <span>
                  <span className="checklist-category">{item.category}</span>
                  <span className="checklist-title">{item.title}</span>
                  <span className="checklist-detail">{item.detail}</span>
                </span>
              </label>
            );
          })}
        </div>

        <div style={{ marginTop: 20 }}>
          <strong style={{ fontSize: '0.92rem' }}>חלוקת המשקלים בבחינה בע״פ (חלק ב׳ — 80% מהציון):</strong>
          <div className="weights-grid">
            {PART_B_WEIGHTS.map((w) => (
              <div key={w.label} className="weight-item">
                <span>{w.label}</span>
                <span className="weight-badge">{w.weight}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
