import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

interface ApiKeyDialogProps {
  isOpen: boolean;
  currentKey: string;
  onSaveKey: (key: string) => void;
  onClose: () => void;
}

export function ApiKeyDialog({ isOpen, currentKey, onSaveKey, onClose }: ApiKeyDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(currentKey);

  useEffect(() => {
    setDraft(currentKey);
  }, [currentKey, isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    else if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleSave = () => {
    onSaveKey(draft.trim());
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="key-dialog"
      aria-labelledby="key-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
    >
      <div className="key-dialog-header">
        <h1 id="key-dialog-title">
          <Icon name="key" size={20} style={{ color: 'var(--blue)' }} />
          מפתח Gemini AI חינמי (אופציונלי)
        </h1>
        <form method="dialog">
          <button type="submit" className="btn btn-subtle btn-sm" aria-label="סגור חלון מפתח AI">
            <Icon name="close" size={18} />
          </button>
        </form>
      </div>

      <div className="key-dialog-body">
        <p style={{ margin: '0 0 12px', fontSize: '0.92rem', color: 'var(--ink-secondary)' }}>
          ניתן להשתמש באתר במלואו גם ללא מפתח (בעזרת ניתוח קוד מובנה ושאלון מותאם). אם תרצו ניתוח עומק ומשוב בוחן חופשי בזמן אמת, אפשר להזין מפתח חינמי מ-{' '}
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--blue-ink)', fontWeight: 600 }}
          >
            Google AI Studio
          </a>
          .
        </p>

        <label htmlFor="user-gemini-key-input" className="answer-label">
          מפתח API זמני:
        </label>
        <input
          id="user-gemini-key-input"
          type="password"
          dir="ltr"
          className="code-search-input"
          style={{ padding: '10px 12px', fontSize: '0.92rem' }}
          placeholder="AIza..."
          autoComplete="off"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />

        <div className="privacy-note" style={{ marginTop: 10 }}>
          <Icon name="lock" size={16} style={{ color: 'var(--green)' }} />
          <span>המפתח נשמר בזיכרון הלשונית בלבד ויימחק עם סגירת הדף.</span>
        </div>

        <div className="key-dialog-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={handleSave}>
            שמור לזמן הגלישה
          </button>
          {currentKey && (
            <button
              type="button"
              className="btn btn-outlined btn-sm"
              onClick={() => {
                setDraft('');
                onSaveKey('');
                onClose();
              }}
            >
              נקה מפתח
            </button>
          )}
          <form method="dialog">
            <button type="submit" className="btn btn-subtle btn-sm">
              ביטול
            </button>
          </form>
        </div>
      </div>
    </dialog>
  );
}
