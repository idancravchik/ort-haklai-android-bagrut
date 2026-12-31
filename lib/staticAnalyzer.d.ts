import type { ProjectFile, QuizQuestion, RubricReport, StaticSummary } from '../src/types';

export function analyzeProjectStatic(
  files: ProjectFile[],
  assetList: string[],
  projectName: string
): StaticSummary;

export function enforceRubricVerdict(report: RubricReport): RubricReport;

export function buildDeterministicRubricFallback(summary: StaticSummary): RubricReport;

export function buildDeterministicQuizFallback(
  summary: StaticSummary,
  files: ProjectFile[]
): QuizQuestion[];
