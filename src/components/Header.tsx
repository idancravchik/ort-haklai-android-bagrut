import { Icon } from './Icon';

interface HeaderProps {
  hasProject: boolean;
  activeTab: 'rubric' | 'quiz';
  hasUserApiKey: boolean;
  onTabChange: (tab: 'rubric' | 'quiz') => void;
  onOpenApiKey: () => void;
  onReset: () => void;
}

export function Header({
  hasProject,
  activeTab,
  hasUserApiKey,
  onTabChange,
  onOpenApiKey,
  onReset,
}: HeaderProps) {
  return (
    <header className="site-header">
      <a href="#main-heading" className="skip-link visually-hidden">
        דלג לתוכן הראשי
      </a>
      <div className="container header-inner">
        <a
          href="#top"
          className="brand-group"
          onClick={(e) => {
            e.preventDefault();
            onReset();
          }}
        >
          <div className="brand-emblem" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3L2 8l10 5 10-5-10-5z" fill="#1A73E8" />
              <path d="M6 10.5V15c0 2.2 2.7 4 6 4s6-1.8 6-4v-4.5l-6 3-6-3z" fill="#1E8E3E" />
              <circle cx="20" cy="14" r="1.6" fill="#F9AB00" />
              <path d="M20 9v4" stroke="#F9AB00" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-title">בית ספר אורט חקלאי</span>
            <span className="brand-subtitle">מאמן בגרות אנדרואיד · 5 יח״ל (תשפ״ז)</span>
          </div>
        </a>

        <nav className="header-nav" aria-label="ניווט ראשי">
          {hasProject && (
            <>
              <button
                type="button"
                className={`nav-pill ${activeTab === 'rubric' ? 'active' : ''}`}
                onClick={() => onTabChange('rubric')}
              >
                <Icon name="fact_check" size={18} />
                בדיקת מחוון
              </button>
              <button
                type="button"
                className={`nav-pill ${activeTab === 'quiz' ? 'active' : ''}`}
                onClick={() => onTabChange('quiz')}
              >
                <Icon name="quiz" size={18} />
                שאלון בגרות (25)
              </button>
            </>
          )}
          <button type="button" id="api-key-btn" className="nav-pill" onClick={onOpenApiKey}>
            <span className={`key-dot ${hasUserApiKey ? 'active' : ''}`} aria-hidden="true" />
            <Icon name="key" size={18} />
            מפתח AI
          </button>
          {hasProject && (
            <button type="button" className="btn btn-outlined btn-sm" onClick={onReset}>
              <Icon name="upload_file" size={18} />
              פרויקט חדש
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
