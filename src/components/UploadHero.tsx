import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Icon } from './Icon';

interface UploadHeroProps {
  isExtracting: boolean;
  progress: { percent: number; label: string } | null;
  error: string | null;
  onFileSelected: (file: File) => void;
  onRepoSubmit: (repoInput: string) => void;
}

export function UploadHero({
  isExtracting,
  progress,
  error,
  onFileSelected,
  onRepoSubmit,
}: UploadHeroProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [repoInput, setRepoInput] = useState('');

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (isExtracting) return;
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      onFileSelected(dropped);
    }
  };

  const handleRepoFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isExtracting) return;
    onRepoSubmit(repoInput);
  };

  return (
    <section id="top" aria-labelledby="main-heading">
      <div className="hero-surface">
        <div className="hero-header">
          <div className="hero-school-tag">
            <Icon name="eco" size={18} />
            מגמת הנדסת תוכנה ומדעי המחשב · אורט חקלאי
          </div>
          <h1 id="main-heading" tabIndex={-1} className="hero-title">
            מתכוננים לבגרות בפרויקטי אנדרואיד — בית ספר אורט חקלאי
          </h1>
          <p className="hero-subtitle">
            העלו את קובץ ה-ZIP של פרויקט האנדרואיד שלכם או הדביקו כתובת של ריפוזיטורי ציבורי,
            וקבלו בדיקת עמידה מלאה במחוון משרד החינוך (תשפ״ז, 5 יח״ל) ושאלון הכנה מותאם אישית של 25 שאלות פתוחות.
          </p>
        </div>

        <div className="upload-options-grid">
          <div
            className={`upload-dropzone ${dragging ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              if (!isExtracting) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <span className="option-badge blue">אפשרות 1</span>
            <div className="dropzone-icon-wrap" aria-hidden="true">
              <Icon name="folder_zip" size={28} />
            </div>
            <h2 className="dropzone-title">העלאת קובץ ZIP</h2>
            <p className="dropzone-hint">
              גררו לכאן את תיקיית הפרויקט הדחוסה (.zip) או בחרו קובץ מהמחשב — קבצי build ומדיה מסוננים אוטומטית.
            </p>

            <input
              ref={inputRef}
              id="zip-file-input"
              type="file"
              accept=".zip,application/zip"
              className="visually-hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onFileSelected(file);
                e.target.value = '';
              }}
            />

            <div className="dropzone-actions">
              <button
                type="button"
                id="upload-zip-btn"
                className="btn btn-primary"
                disabled={isExtracting}
                onClick={() => inputRef.current?.click()}
              >
                <Icon name="upload" size={19} />
                העלאת קובץ ZIP
              </button>
            </div>
          </div>

          <div className="repo-card">
            <span className="option-badge green">אפשרות 2</span>
            <div className="repo-icon-wrap" aria-hidden="true">
              <Icon name="public" size={28} />
            </div>
            <h2 className="dropzone-title">קישור לריפוזיטורי ציבורי</h2>
            <p className="dropzone-hint">
              הדביקו דומיין או כתובת של ריפוזיטורי ציבורי (GitHub או GitLab) — הטעינה מתבצעת ישירות מהדפדפן.
            </p>

            <form className="repo-form" onSubmit={handleRepoFormSubmit} noValidate>
              <label htmlFor="repo-url-input" className="visually-hidden">
                כתובת או דומיין של ריפוזיטורי ציבורי
              </label>
              <div className="repo-input-wrap">
                <Icon name="link" size={18} className="repo-input-icon" />
                <input
                  id="repo-url-input"
                  type="text"
                  dir="ltr"
                  className="repo-input"
                  placeholder="github.com/username/android-project"
                  autoComplete="off"
                  spellCheck={false}
                  value={repoInput}
                  disabled={isExtracting}
                  onChange={(e) => setRepoInput(e.target.value)}
                />
              </div>
              <p className="repo-examples" dir="ltr">
                github.com/owner/repo · gitlab.com/group/project · owner/repo
              </p>
              <div className="dropzone-actions">
                <button
                  type="submit"
                  id="load-repo-btn"
                  className="btn btn-green"
                  disabled={isExtracting}
                >
                  <Icon name="download" size={19} />
                  טען פרויקט מהריפו
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="hero-privacy-bar">
          <div className="privacy-note">
            <Icon name="verified_user" size={16} style={{ color: 'var(--green)' }} />
            עיבוד בזיכרון בלבד — הפרויקט, התשובות והתוצאות אינם נשמרים בשום מקום.
          </div>

          {isExtracting && progress && (
            <div className="upload-progress" aria-live="polite">
              <span>{progress.label}</span>
              <div
                className="progress-track"
                role="progressbar"
                aria-valuenow={progress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="progress-fill" style={{ width: `${progress.percent}%` }} />
              </div>
            </div>
          )}

          {error && (
            <div className="banner error" role="alert" style={{ maxWidth: 820, margin: '16px auto 0' }}>
              <Icon name="error" size={20} />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>

      <div className="capabilities-grid">
        <article className="capability-card">
          <div className="capability-icon blue" aria-hidden="true">
            <Icon name="fact_check" size={24} />
          </div>
          <h2>1. ניתוח עמידה במחוון משרד החינוך (תשפ״ז)</h2>
          <p>
            בדיקה סעיף-אחר-סעיף של דרישות החובה (1–4), נתיבי AI (סעיף 5), נושאי ליבה (סעיף 6), בסיס נתונים (סעיף 7 כולל כלל הזיכוי האוטומטי לסעיף 10), הרחבות (8–10) ומדדי איכות עם הפניות ישירות לקוד.
          </p>
        </article>

        <article className="capability-card">
          <div className="capability-icon green" aria-hidden="true">
            <Icon name="quiz" size={24} />
          </div>
          <h2>2. שאלון בגרות מותאם אישית — 25 שאלות</h2>
          <p>
            5 שאלות פתוחות בכל דרגת קושי (רמות 1–5) שנבנות ישירות על המחלקות, הפונקציות, המסכים ובסיס הנתונים של הפרויקט שלכם — כולל משוב בוחן AI, ציון 0–100, רמזים ותשובת מופת.
          </p>
        </article>
      </div>
    </section>
  );
}
