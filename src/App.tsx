import { useCallback, useState } from 'react';
import { ApiKeyDialog } from './components/ApiKeyDialog';
import { CodeViewerDialog } from './components/CodeViewerDialog';
import { Header } from './components/Header';
import { ProjectOverview } from './components/ProjectOverview';
import { QuizView } from './components/QuizView';
import { RubricView } from './components/RubricView';
import { UploadHero } from './components/UploadHero';
import type {
  ExtractedProject,
  QuizApiResponse,
  RubricApiResponse,
} from './types';
import {
  analyzeRubricInBrowserAI,
  generateQuizInBrowserAI,
  isStaticHost,
} from './utils/browserGemini';
import {
  runLocalQuizGeneration,
  runLocalRubricAnalysis,
  safeFetchJson,
} from './utils/clientFallback';
import { loadPublicAndroidRepo } from './utils/repoLoader';
import { extractAndroidZip } from './utils/zipExtractor';

export function App() {
  const [project, setProject] = useState<ExtractedProject | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{ percent: number; label: string } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'rubric' | 'quiz'>('rubric');

  const [rubricData, setRubricData] = useState<RubricApiResponse | null>(null);
  const [isLoadingRubric, setIsLoadingRubric] = useState(false);

  const [quizData, setQuizData] = useState<QuizApiResponse | null>(null);
  const [isLoadingQuiz, setIsLoadingQuiz] = useState(false);

  const [codeDialogOpen, setCodeDialogOpen] = useState(false);
  const [codeSelectedPath, setCodeSelectedPath] = useState<string | null>(null);

  const [userApiKey, setUserApiKey] = useState('');
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false);

  const runRubricAnalysis = useCallback(
    async (extracted: ExtractedProject, keyOverride?: string) => {
      setIsLoadingRubric(true);
      const activeKey = (keyOverride ?? userApiKey).trim();
      const staticOnly = isStaticHost();

      if (staticOnly) {
        if (activeKey) {
          try {
            const data = await analyzeRubricInBrowserAI(extracted, activeKey);
            setRubricData(data);
          } catch {
            const fallback = runLocalRubricAnalysis(extracted);
            setRubricData({
              ...fallback,
              warning:
                'מפתח ה-AI שסופק אינו תקין או שחרג מהמכסה — מוצג ניתוח מחוון מובנה ומלא בדפדפן.',
            });
          } finally {
            setIsLoadingRubric(false);
          }
          return;
        }
        setRubricData(runLocalRubricAnalysis(extracted));
        setIsLoadingRubric(false);
        return;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (activeKey) headers['X-User-Gemini-Key'] = activeKey;

      try {
        const data = await safeFetchJson<RubricApiResponse>('/api/analyze-rubric', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            projectName: extracted.projectName,
            files: extracted.payloadFiles,
            assetList: extracted.assetList,
          }),
        });
        setRubricData(data);
      } catch {
        if (activeKey) {
          try {
            const data = await analyzeRubricInBrowserAI(extracted, activeKey);
            setRubricData(data);
            return;
          } catch {
            // fall through to local engine
          }
        }
        setRubricData(runLocalRubricAnalysis(extracted));
      } finally {
        setIsLoadingRubric(false);
      }
    },
    [userApiKey]
  );

  const runQuizGeneration = useCallback(
    async (extracted: ExtractedProject, keyOverride?: string) => {
      setIsLoadingQuiz(true);
      const activeKey = (keyOverride ?? userApiKey).trim();
      const staticOnly = isStaticHost();

      if (staticOnly) {
        if (activeKey) {
          try {
            const data = await generateQuizInBrowserAI(extracted, activeKey);
            setQuizData(data);
          } catch {
            const fallback = runLocalQuizGeneration(extracted);
            setQuizData({
              ...fallback,
              warning:
                'מפתח ה-AI שסופק אינו תקין או שחרג מהמכסה — הופקו 25 שאלות מובנות מותאמות לפרויקט.',
            });
          } finally {
            setIsLoadingQuiz(false);
          }
          return;
        }
        setQuizData(runLocalQuizGeneration(extracted));
        setIsLoadingQuiz(false);
        return;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (activeKey) headers['X-User-Gemini-Key'] = activeKey;

      try {
        const data = await safeFetchJson<QuizApiResponse>('/api/generate-quiz', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            projectName: extracted.projectName,
            files: extracted.payloadFiles,
            assetList: extracted.assetList,
          }),
        });
        setQuizData(data);
      } catch {
        if (activeKey) {
          try {
            const data = await generateQuizInBrowserAI(extracted, activeKey);
            setQuizData(data);
            return;
          } catch {
            // fall through to local engine
          }
        }
        setQuizData(runLocalQuizGeneration(extracted));
      } finally {
        setIsLoadingQuiz(false);
      }
    },
    [userApiKey]
  );

  const activateExtractedProject = useCallback(
    (extracted: ExtractedProject) => {
      if (extracted.files.length === 0 || !extracted.isLikelyAndroidProject) {
        throw new Error(
          'לא נמצאו קבצי פרויקט אנדרואיד תקינים בפרויקט (AndroidManifest.xml, Gradle, Java/Kotlin/C#).'
        );
      }
      setProject(extracted);
      setRubricData(null);
      setQuizData(null);
      setActiveTab('rubric');
      setCodeSelectedPath(extracted.files[0]?.path || null);

      void runRubricAnalysis(extracted);
    },
    [runRubricAnalysis]
  );

  const processZipFile = useCallback(
    async (file: File) => {
      setUploadError(null);
      setIsExtracting(true);
      setExtractProgress({ percent: 10, label: 'מתחיל קריאת קובץ…' });
      try {
        const extracted = await extractAndroidZip(file, setExtractProgress);
        activateExtractedProject(extracted);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'לא הצלחנו לקרוא את קובץ ה-ZIP.');
      } finally {
        setIsExtracting(false);
        setExtractProgress(null);
      }
    },
    [activateExtractedProject]
  );

  const processPublicRepo = useCallback(
    async (repoInput: string) => {
      setUploadError(null);
      setIsExtracting(true);
      setExtractProgress({ percent: 10, label: 'מפענח את כתובת הריפוזיטורי…' });
      try {
        const extracted = await loadPublicAndroidRepo(repoInput, setExtractProgress);
        activateExtractedProject(extracted);
      } catch (err) {
        setUploadError(
          err instanceof Error
            ? err.message
            : 'לא הצלחנו לטעון את הריפוזיטורי הציבורי. נסו להעלות קובץ ZIP באפשרות 1.'
        );
      } finally {
        setIsExtracting(false);
        setExtractProgress(null);
      }
    },
    [activateExtractedProject]
  );

  const handleTabChange = (tab: 'rubric' | 'quiz') => {
    setActiveTab(tab);
    if (tab === 'quiz' && project && !quizData && !isLoadingQuiz) {
      void runQuizGeneration(project);
    }
  };

  const handleOpenFile = (path: string) => {
    setCodeSelectedPath(path);
    setCodeDialogOpen(true);
  };

  const handleReset = () => {
    setProject(null);
    setRubricData(null);
    setQuizData(null);
    setUploadError(null);
    setActiveTab('rubric');
    setCodeDialogOpen(false);
  };

  return (
    <div className="app-shell">
      <Header
        hasProject={Boolean(project)}
        activeTab={activeTab}
        hasUserApiKey={Boolean(userApiKey.trim())}
        onTabChange={handleTabChange}
        onOpenApiKey={() => setApiKeyDialogOpen(true)}
        onReset={handleReset}
      />

      <main className="main-content">
        <div className="container">
          {!project ? (
            <UploadHero
              isExtracting={isExtracting}
              progress={extractProgress}
              error={uploadError}
              onFileSelected={processZipFile}
              onRepoSubmit={processPublicRepo}
            />
          ) : (
            <>
              <ProjectOverview
                project={project}
                staticSummary={rubricData?.staticSummary || null}
                activeTab={activeTab}
                onTabChange={handleTabChange}
                onOpenCodeBrowser={() => setCodeDialogOpen(true)}
                quizCount={quizData?.totalQuestions ?? 25}
              />

              {activeTab === 'rubric' && (
                <>
                  {isLoadingRubric && !rubricData && (
                    <div className="loading-card" aria-live="polite">
                      <div className="spinner" aria-hidden="true" />
                      <p style={{ margin: '0 0 4px', fontWeight: 700, fontSize: '1.05rem' }}>
                        מנתח את הפרויקט מול מחוון משרד החינוך (תשפ״ז)…
                      </p>
                      <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
                        סורק את קבצי הקוד, AndroidManifest.xml, בסיס הנתונים וההרחבות.
                      </p>
                    </div>
                  )}

                  {rubricData && (
                    <RubricView
                      report={rubricData.report}
                      aiMode={rubricData.aiMode}
                      warning={rubricData.warning}
                      onOpenFile={handleOpenFile}
                      onReanalyze={() => void runRubricAnalysis(project)}
                      isReanalyzing={isLoadingRubric}
                    />
                  )}
                </>
              )}

              {activeTab === 'quiz' && (
                <>
                  {isLoadingQuiz && !quizData && (
                    <div className="loading-card" aria-live="polite">
                      <div
                        className="spinner"
                        style={{ borderTopColor: 'var(--green)' }}
                        aria-hidden="true"
                      />
                      <p style={{ margin: '0 0 4px', fontWeight: 700, fontSize: '1.05rem' }}>
                        מייצר 25 שאלות בגרות מותאמות אישית לפרויקט שלכם…
                      </p>
                      <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
                        5 שאלות פתוחות בכל דרגת קושי (רמות 1–5) המבוססות על המחלקות והקוד שהעליתם.
                      </p>
                    </div>
                  )}

                  {quizData && (
                    <QuizView
                      questions={quizData.questions}
                      files={project.files}
                      aiMode={quizData.aiMode}
                      warning={quizData.warning}
                      userApiKey={userApiKey}
                      onOpenFile={handleOpenFile}
                      onRegenerate={() => void runQuizGeneration(project)}
                      isRegenerating={isLoadingQuiz}
                    />
                  )}
                </>
              )}
            </>
          )}
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>בית ספר אורט חקלאי · תרגול והכנה לבגרות באנדרואיד (5 יח״ל, תשפ״ז)</span>
          <span>הערכה חינוכית לעזר לימודי בלבד · ללא שמירת נתונים</span>
        </div>
      </footer>

      {project && (
        <CodeViewerDialog
          files={project.files}
          selectedPath={codeSelectedPath}
          isOpen={codeDialogOpen}
          onSelectPath={setCodeSelectedPath}
          onClose={() => setCodeDialogOpen(false)}
        />
      )}

      <ApiKeyDialog
        isOpen={apiKeyDialogOpen}
        currentKey={userApiKey}
        onSaveKey={(key) => {
          setUserApiKey(key);
          if (project && key) {
            if (activeTab === 'rubric') {
              void runRubricAnalysis(project, key);
            } else {
              void runQuizGeneration(project, key);
            }
          }
        }}
        onClose={() => setApiKeyDialogOpen(false)}
      />
    </div>
  );
}

export default App;
