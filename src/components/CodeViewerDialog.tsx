import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectFile } from '../types';
import { Icon } from './Icon';

interface CodeViewerDialogProps {
  files: ProjectFile[];
  selectedPath: string | null;
  isOpen: boolean;
  onSelectPath: (path: string) => void;
  onClose: () => void;
}

export function CodeViewerDialog({
  files,
  selectedPath,
  isOpen,
  onSelectPath,
  onClose,
}: CodeViewerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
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
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.path.toLowerCase().includes(q));
  }, [files, search]);

  const activeFile = useMemo(() => {
    if (selectedPath) {
      const exact = files.find((f) => f.path === selectedPath);
      if (exact) return exact;
      const base = selectedPath.split('/').pop()?.toLowerCase();
      if (base) {
        const byBase = files.find((f) => f.path.split('/').pop()?.toLowerCase() === base);
        if (byBase) return byBase;
      }
    }
    return filteredFiles[0] || files[0] || null;
  }, [files, filteredFiles, selectedPath]);

  const lines = useMemo(
    () => (activeFile ? activeFile.content.split(/\r?\n/) : []),
    [activeFile]
  );

  return (
    <dialog
      ref={dialogRef}
      className="code-dialog"
      aria-labelledby="code-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
    >
      <div className="code-dialog-header">
        <h1 id="code-dialog-title">
          <Icon name="code" size={20} style={{ color: 'var(--blue)' }} />
          תצוגת קוד הפרויקט ({files.length} קבצים)
        </h1>
        <form method="dialog">
          <button type="submit" className="btn btn-subtle btn-sm" aria-label="סגור תצוגת קוד">
            <Icon name="close" size={18} />
            סגור
          </button>
        </form>
      </div>

      <div className="code-dialog-body">
        <aside className="code-sidebar" aria-label="רשימת קבצי הפרויקט">
          <div className="code-search-wrap">
            <label htmlFor="code-file-search" className="visually-hidden">
              חיפוש קובץ בפרויקט
            </label>
            <input
              id="code-file-search"
              type="search"
              className="code-search-input"
              placeholder="חפש קובץ…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="code-file-list">
            {filteredFiles.map((f) => {
              const short = f.path.split('/').pop() || f.path;
              const isActive = activeFile?.path === f.path;
              return (
                <button
                  key={f.path}
                  type="button"
                  className={`code-file-btn ${isActive ? 'active' : ''}`}
                  onClick={() => onSelectPath(f.path)}
                  title={f.path}
                >
                  {short}
                </button>
              );
            })}
          </div>
        </aside>

        <div className="code-pane">
          <div className="code-pane-bar">
            {activeFile ? activeFile.path : 'לא נבחר קובץ'}
          </div>
          <div className="code-pre-wrap">
            {lines.map((line, i) => (
              <div key={i} className="code-line">
                <span className="code-line-num">{i + 1}</span>
                <span className="code-line-text">{line || ' '}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </dialog>
  );
}
