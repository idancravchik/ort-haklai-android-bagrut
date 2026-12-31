import type { ExtractedProject, StaticSummary } from '../types';
import { Icon } from './Icon';

interface ProjectOverviewProps {
  project: ExtractedProject;
  staticSummary: StaticSummary | null;
  activeTab: 'rubric' | 'quiz';
  onTabChange: (tab: 'rubric' | 'quiz') => void;
  onOpenCodeBrowser: () => void;
  quizCount: number | null;
}

export function ProjectOverview({
  project,
  staticSummary,
  activeTab,
  onTabChange,
  onOpenCodeBrowser,
  quizCount,
}: ProjectOverviewProps) {
  return (
    <section className="overview-card" aria-labelledby="main-heading">
      <div className="overview-top">
        <div className="overview-title-block">
          <h1
            id="main-heading"
            tabIndex={-1}
            style={{
              margin: '0 0 6px',
              fontSize: '1.4rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Icon name="android" size={26} style={{ color: 'var(--green)' }} />
            {project.projectName}
          </h1>
          <div className="overview-meta">
            {staticSummary && (
              <>
                <span dir="ltr">
                  <Icon name="package_2" size={16} />
                  {staticSummary.packageName}
                </span>
                <span>
                  <Icon name="code" size={16} />
                  {staticSummary.languages.join(' / ')}
                </span>
                <span>
                  <Icon name="smartphone" size={16} />
                  {staticSummary.screenCount} מסכים
                </span>
                <span>
                  <Icon name="database" size={16} />
                  {staticSummary.database.dbTypes.length > 0
                    ? staticSummary.database.dbTypes.join(' + ')
                    : 'לא זוהה DB'}
                </span>
              </>
            )}
            <span>
              <Icon name="description" size={16} />
              {project.files.length} קבצי מקור נטענו ({project.skippedCount} סוננו)
            </span>
            {project.redactedSecretsCount > 0 && (
              <span style={{ color: 'var(--green-ink)' }}>
                <Icon name="shield" size={16} />
                {project.redactedSecretsCount} מחרוזות רגישות הוסתרו אוטומטית
              </span>
            )}
            {project.sourceUrl && project.sourceLabel && (
              <a
                href={project.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                dir="ltr"
                className="source-repo-chip"
              >
                <Icon name="public" size={15} />
                {project.sourceLabel}
              </a>
            )}
          </div>
        </div>

        <div className="overview-actions">
          <button type="button" className="btn btn-outlined btn-sm" onClick={onOpenCodeBrowser}>
            <Icon name="folder_open" size={18} />
            עיון בקבצי הפרויקט
          </button>
        </div>
      </div>

      <div className="mode-tabs" role="tablist" aria-label="פונקציות ניתוח ותרגול">
        <button
          type="button"
          id="tab-rubric"
          role="tab"
          aria-selected={activeTab === 'rubric'}
          aria-controls="panel-rubric"
          className="mode-tab"
          onClick={() => onTabChange('rubric')}
        >
          <div className="mode-tab-icon" aria-hidden="true">
            <Icon name="fact_check" size={22} />
          </div>
          <span>
            <span className="mode-tab-title">בדיקת מחוון משרד החינוך</span>
            <span className="mode-tab-desc">עמידה בתקן 5 יח״ל תשפ״ז, פערים והמלצות שיפור</span>
          </span>
        </button>

        <button
          type="button"
          id="tab-quiz"
          role="tab"
          aria-selected={activeTab === 'quiz'}
          aria-controls="panel-quiz"
          className="mode-tab"
          onClick={() => onTabChange('quiz')}
        >
          <div className="mode-tab-icon quiz-accent" aria-hidden="true">
            <Icon name="quiz" size={22} />
          </div>
          <span>
            <span className="mode-tab-title">
              שאלון הכנה לבגרות ({quizCount ?? 25} שאלות)
            </span>
            <span className="mode-tab-desc">5 שאלות פתוחות בכל רמת קושי עם משוב AI</span>
          </span>
        </button>
      </div>
    </section>
  );
}
