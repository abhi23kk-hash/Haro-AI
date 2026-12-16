import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ClipboardList,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { ExamSetupConfig, SavedExamTest } from '../../types';
import { ExamSetupCard } from './ExamSetupCard';
import { ExamTestCard } from './ExamTestCard';

export type ExamStudioViewMode = 'setup' | 'test' | 'library';

export interface ExamStudioLaunchPayload {
  open: boolean;
  view: ExamStudioViewMode;
  setup?: ExamSetupConfig;
  test?: SavedExamTest;
  title?: string;
  sourceMessageId?: string;
}

interface ExamStudioPageProps {
  launch: ExamStudioLaunchPayload;
  savedTests: SavedExamTest[];
  onClose: () => void;
  onTestGenerated?: (test: SavedExamTest, introText: string, messageId?: string) => void;
  onSavedTestsChanged?: () => void;
  onDeleteSavedTest?: (testId: string) => void;
}

const DEFAULT_SETUP: ExamSetupConfig = {
  topic: '',
  examFocus: 'Universal (Exam & Interview)',
  counts: { mcq: 3, written: 2, algorithm: 0, pseudocode: 0, code: 1 },
};

export const ExamStudioPage: React.FC<ExamStudioPageProps> = ({
  launch,
  savedTests,
  onClose,
  onTestGenerated,
  onSavedTestsChanged,
  onDeleteSavedTest,
}) => {
  const [view, setView] = useState<ExamStudioViewMode>(launch.view || 'setup');
  const [activeSetup, setActiveSetup] = useState<ExamSetupConfig>(launch.setup || DEFAULT_SETUP);
  const [activeTest, setActiveTest] = useState<SavedExamTest | undefined>(launch.test);

  useEffect(() => {
    setView(launch.view);
    if (launch.setup) {
      setActiveSetup(launch.setup);
    } else if (launch.view === 'setup') {
      setActiveSetup(DEFAULT_SETUP);
    }
    if (launch.test) {
      setActiveTest(launch.test);
    }
  }, [launch]);

  useEffect(() => {
    if (!launch.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [launch.open, onClose]);

  if (!launch.open) return null;

  const headerTitle =
    view === 'setup'
      ? activeSetup.topic
        ? `Configure Test · ${activeSetup.topic}`
        : 'Configure New Exam Test'
      : view === 'test' && activeTest
        ? activeTest.title
        : 'Saved Tests & Retry Library';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#070E1E] text-slate-100 flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Exam and Interview Test Studio Page"
    >
      {/* Dedicated Separate Page Header */}
      <header className="h-16 px-4 sm:px-6 border-b border-slate-800 bg-[#0D182E] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-cyan-400" aria-hidden="true" />
            <span>Back to Chat</span>
          </button>

          <div className="min-w-0 hidden sm:block">
            <div className="text-sm font-semibold text-slate-100 truncate">{headerTitle}</div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setView('library')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
              view === 'library'
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span className="tabular-nums">Saved Tests ({savedTests.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveSetup(DEFAULT_SETUP);
              setView('setup');
            }}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
              view === 'setup'
                ? 'bg-cyan-500 border-cyan-400 text-slate-950'
                : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-200'
            }`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Test</span>
          </button>
        </div>
      </header>

      {/* Main Dedicated Full-Page Workspace */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-5 sm:py-7">
        <div className={view === 'setup' ? 'max-w-3xl mx-auto' : 'max-w-4xl mx-auto'}>
          {view === 'setup' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-semibold text-slate-100">
                  {activeSetup.topic
                    ? `Prepare Test: ${activeSetup.topic}`
                    : 'Prepare a Custom Exam or Interview Test'}
                </h1>
                <p className="text-sm text-slate-400">
                  Choose your exam standard and enter how many questions you want (0 to 10 maximum total across MCQs, Answer the Following, Algorithm, Pseudocode, and Code).
                </p>
              </div>

              <ExamSetupCard
                setup={activeSetup}
                title={launch.title || 'Select Question Formats & Counts'}
                onTestGenerated={(test, introText) => {
                  setActiveTest(test);
                  setView('test');
                  onSavedTestsChanged?.();
                  onTestGenerated?.(test, introText, launch.sourceMessageId);
                }}
                onSavedTestsChanged={onSavedTestsChanged}
                onOpenFollowUpTest={(newTest) => {
                  setActiveTest(newTest);
                  setView('test');
                }}
              />
            </div>
          )}

          {view === 'test' && activeTest && (
            <div className="space-y-3">
              <ExamTestCard
                test={activeTest}
                onSavedTestsChanged={onSavedTestsChanged}
                onOpenFollowUpTest={(newTest) => {
                  setActiveTest(newTest);
                  setView('test');
                }}
              />
            </div>
          )}

          {view === 'library' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-semibold text-slate-100">Saved Tests Memory</h1>
                  <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                    Start or retry any generated test unlimited times. Every attempt score is saved here.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSetup(DEFAULT_SETUP);
                    setView('setup');
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create New Test</span>
                </button>
              </div>

              {savedTests.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-[#0D182E] p-10 text-center space-y-3">
                  <ClipboardList className="w-8 h-8 mx-auto text-slate-500" />
                  <div className="text-sm font-medium text-slate-200">No saved tests yet</div>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Create your first VTU, GATE, KCET, technical interview, or universal subject test and it will stay saved here for unlimited retries.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSetup(DEFAULT_SETUP);
                      setView('setup');
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition cursor-pointer"
                  >
                    Configure Your First Test
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {savedTests.map((t) => {
                    const maxMarks = t.questions.reduce(
                      (s, q) => s + (q.metadata?.marks || 5),
                      0
                    );
                    const latest = t.attempts?.[0];
                    const bestScore =
                      t.attempts && t.attempts.length > 0
                        ? Math.max(...t.attempts.map((a) => a.scoreAwarded))
                        : null;
                    return (
                      <div
                        key={t.id}
                        className="rounded-xl border border-slate-800 bg-[#0D182E] p-4 flex flex-col justify-between gap-3 hover:border-cyan-500/40 transition"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h2 className="text-sm font-semibold text-slate-100 truncate">
                              {t.title}
                            </h2>
                            <div className="text-xs text-slate-400 font-mono tabular-nums mt-1">
                              {t.examFocus} · {t.questions.length} Qs · {maxMarks} Marks
                            </div>
                          </div>
                          {onDeleteSavedTest && (
                            <button
                              type="button"
                              onClick={() => onDeleteSavedTest(t.id)}
                              title="Delete saved test"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                          <div className="text-xs font-mono tabular-nums text-slate-400">
                            {t.attempts?.length > 0 ? (
                              <span>
                                {t.attempts.length} attempt{t.attempts.length === 1 ? '' : 's'} · Best{' '}
                                <strong className="text-cyan-300">
                                  {bestScore}/{latest?.totalMarks || maxMarks}
                                </strong>
                              </span>
                            ) : (
                              <span>Ready to attempt</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTest(t);
                              setView('test');
                            }}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                          >
                            {t.attempts?.length > 0 ? (
                              <>
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Retry Test</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5" />
                                <span>Open Test</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
