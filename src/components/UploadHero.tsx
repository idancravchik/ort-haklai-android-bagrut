import { useRef, useState, type DragEvent } from 'react';
import { Icon } from './Icon';

interface UploadHeroProps {
  isExtracting: boolean;
  progress: { percent: number; label: string } | null;
  error: string | null;
  onFileSelected: (file: File) => void;
  onLoadSample: () => void;
}

export function UploadHero({
  isExtracting,
  progress,
  error,
  onFileSelected,
  onLoadSample,
}: UploadHeroProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (isExtracting) return;
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      onFileSelected(dropped);
    }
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
            העלו את קובץ ה-ZIP של פרויקט האנדרואיד שלכם וקבלו בדיקת עמידה מלאה במחוון משרד החינוך
            (תשפ״ז, 5 יח״ל) ושאלון הכנה מותאם אישית של 25 שאלות פתוחות עם משוב AI.
          </p>
        </div>

        <div
          className={`upload-dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isExtracting) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <div className="dropzone-icon-wrap" aria-hidden="true">
            <Icon name="folder_zip" size={30} />
          </div>
          <p className="dropzone-title">העלאת קובץ ZIP של פרויקט אנדרואיד</p>
          <p className="dropzone-hint">
            גררו לכאן את תיקיית הפרויקט הדחוסה (.zip) או בחרו קובץ מהמחשב — קבצי build ומדיה כבדה מסוננים אוטומטית.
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
              העלאת קובץ ZIP של הפרויקט
            </button>

            <button
              type="button"
              id="load-sample-btn"
              className="btn btn-outlined"
              disabled={isExtracting}
              onClick={onLoadSample}
            >
              <Icon name="science" size={19} />
              טען פרויקט לדוגמה (חממה חכמה)
            </button>
          </div>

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
        </div>

        {error && (
          <div className="banner error" role="alert" style={{ maxWidth: 760, margin: '16px auto 0' }}>
            <Icon name="error" size={20} />
            <span>{error}</span>
          </div>
        )}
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
