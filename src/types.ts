export interface ProjectFile {
  path: string;
  content: string;
}

export interface ExtractedProject {
  projectName: string;
  files: ProjectFile[];
  payloadFiles: ProjectFile[];
  assetList: string[];
  skippedCount: number;
  redactedSecretsCount: number;
  hasGoogleServicesJson: boolean;
  totalBytesRead: number;
  isLikelyAndroidProject: boolean;
  sourceType?: 'zip' | 'repo';
  sourceLabel?: string;
  sourceUrl?: string;
}

export interface StaticSummary {
  projectName: string;
  packageName: string;
  languages: string[];
  uiFramework: string;
  totalFiles: number;
  codeFileCount: number;
  xmlFileCount: number;
  totalLines: number;
  codeLines: number;
  commentRatio: number;
  hasAttributionComments: boolean;
  screenCount: number;
  layoutCount: number;
  menuCount: number;
  manifest: {
    permissions: string[];
    activities: string[];
    services: string[];
    receivers: string[];
    providers: string[];
  };
  dependencies: string[];
  assetHighlights: string[];
  database: {
    hasRealDb: boolean;
    hasLocalDb: boolean;
    hasRemoteDb: boolean;
    dbTypes: string[];
    hasRead: boolean;
    hasWrite: boolean;
    isRemoteSync: boolean;
    grantsTwoSection10Credits: boolean;
    hasSharedPrefsOnly: boolean;
  };
}

export type RubricStatus = 'pass' | 'partial' | 'fail' | 'manual';

export interface RubricMandatoryItem {
  id: number;
  title: string;
  status: RubricStatus;
  explanation: string;
  evidenceFiles: string[];
}

export interface RubricTopicItem {
  topicNumber: number;
  name: string;
  status: 'pass' | 'partial' | 'fail';
  explanation: string;
  evidenceFiles: string[];
  note?: string;
}

export interface RubricReport {
  verdict: 'pass_5_units' | 'risk_3_units' | 'fail_mandatory';
  verdictTitle: string;
  overallSummary: string;
  mandatoryGate: RubricMandatoryItem[];
  section5AI: {
    detected: boolean;
    validTrack: string;
    countsAsSection6: boolean;
    status: 'pass' | 'partial' | 'fail';
    explanation: string;
    evidenceFiles: string[];
    futureNote2027_2028: string;
  };
  section6Core: {
    passedCount: number;
    effectiveCountWithAI: number;
    requiredCount: number;
    status: 'pass' | 'partial' | 'fail';
    detectedTopics: RubricTopicItem[];
  };
  section7Database: {
    status: 'pass' | 'partial' | 'fail';
    dbType: string;
    hasRead: boolean;
    hasWrite: boolean;
    isRemoteSync: boolean;
    grantsTwoSection10Credits: boolean;
    explanation: string;
    evidenceFiles: string[];
  };
  section8Advanced: {
    status: 'pass' | 'partial' | 'fail';
    optionMet: 'option1' | 'option2' | 'none';
    remoteDbBonusCredits: number;
    section9Topics: RubricTopicItem[];
    section10Topics: RubricTopicItem[];
    explanation: string;
  };
  qualityMetrics: {
    id: number;
    title: string;
    rating: 'strong' | 'moderate' | 'weak';
    explanation: string;
    evidenceFiles: string[];
  }[];
  bonusPotential: {
    eligible: boolean;
    estimatedPoints: number;
    reason: string;
  };
  estimatedCodeReadinessScore: number;
  actionItems: {
    priority: 'critical' | 'important' | 'bonus';
    title: string;
    description: string;
    rubricRef: string;
  }[];
  modelUsed?: string;
}

export interface RubricApiResponse {
  staticSummary: StaticSummary;
  report: RubricReport;
  aiMode: 'gemini' | 'static-fallback';
  warning: string | null;
}

export interface QuizQuestion {
  id: string;
  number: number;
  level: 1 | 2 | 3 | 4 | 5;
  levelTitle: string;
  question: string;
  category: string;
  rubricRef: string;
  relatedFile: string;
  codeSymbolOrLine: string;
  hint: string;
  modelAnswer: string;
  keyPoints: string[];
}

export interface QuizApiResponse {
  questions: QuizQuestion[];
  countsByLevel: Record<number, number>;
  totalQuestions: number;
  aiMode: 'gemini' | 'static-fallback';
  warning: string | null;
}

export interface AnswerGrade {
  score: number;
  verdict: 'excellent' | 'good' | 'partial' | 'needs_work';
  feedback: string;
  matchedPoints: string[];
  missingPoints: string[];
  examTip: string;
}
