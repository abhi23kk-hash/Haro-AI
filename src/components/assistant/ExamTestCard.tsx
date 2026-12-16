import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  CopyPlus,
  ExternalLink,
  Loader2,
  MoreVertical,
  Play,
  RotateCcw,
  Terminal,
  X,
} from 'lucide-react';
import type {
  ExamQuestionFormat,
  ExamQuestionItem,
  ExamValidationResult,
  SavedExamTest,
} from '../../types';
import { MathRenderer } from './MathRenderer';

interface ExamTestCardProps {
  test: SavedExamTest;
  onSavedTestsChanged?: () => void;
  onOpenFollowUpTest?: (newTest: SavedExamTest) => void;
}

const FORMAT_LABELS: Record<ExamQuestionFormat, string> = {
  mcq: 'MCQ',
  written: 'Answer the Following',
  algorithm: 'Algorithm',
  pseudocode: 'Pseudocode',
  code: 'Code',
};

export const ExamTestCard: React.FC<ExamTestCardProps> = ({
  test,
  onSavedTestsChanged,
  onOpenFollowUpTest,
}) => {
  const [localTest, setLocalTest] = useState<SavedExamTest>(test);
  const [activeIndex, setActiveIndex] = useState(0);
  const [attemptNumber, setAttemptNumber] = useState(() => (test.attempts?.length || 0) + 1);

  // Per-question user responses & evaluations
  const [mcqSelections, setMcqSelections] = useState<Record<string, number>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [validations, setValidations] = useState<Record<string, ExamValidationResult>>({});
  const [validatingIds, setValidatingIds] = useState<Record<string, boolean>>({});
  const [revealedModels, setRevealedModels] = useState<Record<string, boolean>>({});

  // Code runner state per question
  const [runningCodeIds, setRunningCodeIds] = useState<Record<string, boolean>>({});
  const [codeOutputs, setCodeOutputs] = useState<
    Record<string, { stdout: string; stderr: string; exitCode: number | null }>
  >({});

  // Top-right 3-dots question metadata menu
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lastSyncedTestIdRef = useRef<string>('');

  // "More Like This" variant generator
  const [generatingMoreId, setGeneratingMoreId] = useState<string | null>(null);
  const [followUpBanner, setFollowUpBanner] = useState<{
    message: string;
    newTest?: SavedExamTest;
  } | null>(null);

  // Attempt persistence
  const [savingAttempt, setSavingAttempt] = useState(false);
  const [attemptSavedNotice, setAttemptSavedNotice] = useState<string | null>(null);
  const [showPastAttempts, setShowPastAttempts] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setLocalTest(test);
    setActiveIndex(0);
    setAttemptNumber((test.attempts?.length || 0) + 1);
    const initialCode: Record<string, string> = {};
    for (const q of test.questions || []) {
      if (q.format === 'code' && q.starterCode) {
        initialCode[q.id] = q.starterCode;
      }
    }
    setTextAnswers(initialCode);
    setMcqSelections({});
    setValidations({});
    setRevealedModels({});
    setCodeOutputs({});
    setOpenMenuId(null);
    setFollowUpBanner(null);
    setAttemptSavedNotice(null);
    setActionError(null);
    if (test.id && lastSyncedTestIdRef.current !== test.id) {
      lastSyncedTestIdRef.current = test.id;
      onSavedTestsChanged?.();
    }
  }, [test.id, onSavedTestsChanged]);

  // Close 3-dots popover when clicking outside
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    if (openMenuId) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openMenuId]);

  const questions = localTest.questions || [];
  const activeQuestion: ExamQuestionItem | undefined = questions[activeIndex] || questions[0];

  const totalMaxMarks = useMemo(
    () => questions.reduce((sum, q) => sum + (q.metadata?.marks || 5), 0),
    [questions]
  );

  const scoreSummary = useMemo(() => {
    let awarded = 0;
    let answered = 0;
    for (const q of questions) {
      const qMarks = q.metadata?.marks || 5;
      if (q.format === 'mcq') {
        if (typeof mcqSelections[q.id] === 'number') {
          answered += 1;
          if (mcqSelections[q.id] === q.correctIndex) {
            awarded += qMarks;
          }
        }
      } else if (validations[q.id]) {
        answered += 1;
        awarded += validations[q.id].scoreAwarded;
      } else if ((textAnswers[q.id] || '').trim().length > 0) {
        answered += 1;
      }
    }
    return {
      awarded: Math.round(awarded * 10) / 10,
      answered,
    };
  }, [questions, mcqSelections, validations, textAnswers]);

  const isQuestionGraded = (q: ExamQuestionItem) => {
    if (q.format === 'mcq') return typeof mcqSelections[q.id] === 'number';
    return Boolean(validations[q.id]);
  };

  const handleSelectMcq = (q: ExamQuestionItem, optIdx: number) => {
    if (typeof mcqSelections[q.id] === 'number') return;
    setMcqSelections((prev) => ({ ...prev, [q.id]: optIdx }));
    const isRight = optIdx === q.correctIndex;
    void fetch('/api/quiz/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: localTest.userId || 'default',
        topic: localTest.topic,
        correct: isRight,
        conceptTag: q.conceptTag,
        question: q.question,
      }),
    }).catch(() => {});
  };

  const handleValidateAnswer = async (q: ExamQuestionItem) => {
    const answer = (textAnswers[q.id] || '').trim();
    if (!answer) {
      setActionError('Enter your answer or code before validating with AI.');
      return;
    }
    setActionError(null);
    setValidatingIds((prev) => ({ ...prev, [q.id]: true }));
    try {
      const res = await fetch('/api/tests/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: localTest.userId || 'default',
          topic: localTest.topic,
          question: q,
          userAnswer: answer,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.validation) {
        throw new Error(data?.error || 'Could not validate answer right now.');
      }
      setValidations((prev) => ({ ...prev, [q.id]: data.validation }));
      setAttemptSavedNotice(null);
    } catch (err: any) {
      setActionError(err?.message || 'AI validation failed. Please try again.');
    } finally {
      setValidatingIds((prev) => ({ ...prev, [q.id]: false }));
    }
  };

  const handleRunCode = async (q: ExamQuestionItem) => {
    const code = (textAnswers[q.id] || '').trim();
    if (!code) return;
    setRunningCodeIds((prev) => ({ ...prev, [q.id]: true }));
    setActionError(null);
    try {
      const lang = (q.language || 'python').toLowerCase();
      const res = await fetch('/api/execute-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          language: lang === 'js' ? 'javascript' : lang,
        }),
      });
      const data = await res.json();
      setCodeOutputs((prev) => ({
        ...prev,
        [q.id]: {
          stdout: data.stdout || '',
          stderr: data.stderr || '',
          exitCode: typeof data.exitCode === 'number' ? data.exitCode : null,
        },
      }));
    } catch (err: any) {
      setCodeOutputs((prev) => ({
        ...prev,
        [q.id]: {
          stdout: '',
          stderr: err?.message || 'Execution error',
          exitCode: 1,
        },
      }));
    } finally {
      setRunningCodeIds((prev) => ({ ...prev, [q.id]: false }));
    }
  };

  const handleMoreLikeThis = async (q: ExamQuestionItem) => {
    setGeneratingMoreId(q.id);
    setActionError(null);
    setFollowUpBanner(null);
    try {
      const res = await fetch('/api/tests/more-like-this', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: localTest.userId || 'default',
          testId: localTest.id,
          baseQuestion: q,
          count: 1,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not generate a similar question.');
      }

      if (data.updatedTest) {
        const updated: SavedExamTest = data.updatedTest;
        setLocalTest(updated);
        const newIdx = updated.questions.length - 1;
        setActiveIndex(Math.max(0, newIdx));
        const newestQ = updated.questions[newIdx];
        if (newestQ?.format === 'code' && newestQ.starterCode) {
          setTextAnswers((prev) => ({ ...prev, [newestQ.id]: newestQ.starterCode || '' }));
        }
        setFollowUpBanner({
          message: `Added Question ${newIdx + 1} based on Q${activeIndex + 1} and saved it to this test.`,
        });
      } else if (data.createdNewTest) {
        const newTest: SavedExamTest = data.createdNewTest;
        setFollowUpBanner({
          message: `This test is already at the 10-question maximum, so I saved a follow-up practice test "${newTest.title}".`,
          newTest,
        });
      }
      onSavedTestsChanged?.();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to generate follow-up question.');
    } finally {
      setGeneratingMoreId(null);
    }
  };

  const handleRetryTest = () => {
    const resetCode: Record<string, string> = {};
    for (const q of questions) {
      if (q.format === 'code' && q.starterCode) {
        resetCode[q.id] = q.starterCode;
      }
    }
    setMcqSelections({});
    setTextAnswers(resetCode);
    setValidations({});
    setRevealedModels({});
    setCodeOutputs({});
    setActiveIndex(0);
    setOpenMenuId(null);
    setAttemptSavedNotice(null);
    setActionError(null);
    setAttemptNumber((localTest.attempts?.length || 0) + 1);
  };

  const handleSaveAttempt = async () => {
    setSavingAttempt(true);
    setActionError(null);
    try {
      const res = await fetch('/api/tests/attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: localTest.userId || 'default',
          testId: localTest.id,
          attempt: {
            attemptId: `att_${Date.now()}`,
            attemptedAt: new Date().toISOString(),
            totalQuestions: questions.length,
            answeredCount: scoreSummary.answered,
            scoreAwarded: scoreSummary.awarded,
            totalMarks: totalMaxMarks,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.test) {
        throw new Error(data?.error || 'Could not save attempt score.');
      }
      setLocalTest(data.test);
      setAttemptSavedNotice(
        `Saved Attempt #${data.test.attempts.length}: ${scoreSummary.awarded} / ${totalMaxMarks} Marks`
      );
      onSavedTestsChanged?.();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save attempt.');
    } finally {
      setSavingAttempt(false);
    }
  };

  if (!activeQuestion) {
    return null;
  }

  const meta = activeQuestion.metadata;
  const activeValidation = validations[activeQuestion.id];
  const isValidating = Boolean(validatingIds[activeQuestion.id]);
  const isModelOpen = Boolean(revealedModels[activeQuestion.id]);
  const mcqChosen = mcqSelections[activeQuestion.id];
  const codeRunOut = codeOutputs[activeQuestion.id];
  const isRunningCode = Boolean(runningCodeIds[activeQuestion.id]);
  const isMenuOpen = openMenuId === activeQuestion.id;

  return (
    <div className="w-full my-2.5 rounded-xl border border-slate-800 bg-[#0D182E] shadow-xl overflow-visible">
      {/* Header */}
      <div className="px-4 py-3.5 bg-slate-900/90 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-3 rounded-t-xl">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-100 truncate">{localTest.title}</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1 font-mono tabular-nums">
            <span>{localTest.examFocus}</span>
            <span aria-hidden="true">·</span>
            <span>{questions.length} Qs</span>
            <span aria-hidden="true">·</span>
            <span>{totalMaxMarks} Marks</span>
            <span aria-hidden="true">·</span>
            <span>Attempt #{attemptNumber}</span>
            <span aria-hidden="true">·</span>
            <span className="text-cyan-300">
              Score {scoreSummary.awarded}/{totalMaxMarks}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRetryTest}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>Retry Test</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSaveAttempt()}
            disabled={savingAttempt}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            {savingAttempt ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Award className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Save Score</span>
          </button>
        </div>
      </div>

      {/* Question Number Strip */}
      <div className="px-4 py-2.5 border-b border-slate-800/80 bg-slate-950/40 flex items-center gap-1.5 overflow-x-auto">
        {questions.map((q, idx) => {
          const isCurrent = idx === activeIndex;
          const graded = isQuestionGraded(q);
          const hasDraft = (textAnswers[q.id] || '').trim().length > 0 && q.format !== 'code';
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setActiveIndex(idx);
                setOpenMenuId(null);
              }}
              className={`min-w-[38px] min-h-[36px] px-2.5 rounded-lg text-xs font-mono tabular-nums font-medium border transition cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1 ${
                isCurrent
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : graded
                    ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                    : hasDraft
                      ? 'bg-slate-800/90 border-slate-600 text-slate-200'
                      : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
              title={`Q${idx + 1}: ${FORMAT_LABELS[q.format]}`}
            >
              <span>{idx + 1}</span>
              {graded && <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      {/* Banners / Notices */}
      {(attemptSavedNotice || followUpBanner || actionError) && (
        <div className="px-4 pt-3 space-y-2">
          {attemptSavedNotice && (
            <div className="px-3 py-2 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-emerald-200 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="font-mono tabular-nums">{attemptSavedNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setAttemptSavedNotice(null)}
                className="text-emerald-300 hover:text-white cursor-pointer"
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {followUpBanner && (
            <div className="px-3 py-2 rounded-lg bg-cyan-950/50 border border-cyan-500/40 text-cyan-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>{followUpBanner.message}</span>
              {followUpBanner.newTest && onOpenFollowUpTest && (
                <button
                  type="button"
                  onClick={() => onOpenFollowUpTest(followUpBanner.newTest!)}
                  className="px-2.5 py-1 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition cursor-pointer whitespace-nowrap"
                >
                  Open New Test
                </button>
              )}
            </div>
          )}

          {actionError && (
            <div className="px-3 py-2 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}
        </div>
      )}

      {/* Active Question Body */}
      <div className="p-4 space-y-4">
        {/* Question Header + Top-Right 3 Dots Provenance Popover */}
        <div className="flex items-start justify-between gap-3 relative">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
              <span className="text-cyan-300 font-semibold">
                Question {activeIndex + 1} of {questions.length}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-200">{FORMAT_LABELS[activeQuestion.format]}</span>
              <span aria-hidden="true">·</span>
              <span>{meta.marks} Marks</span>
              {activeQuestion.conceptTag && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-400 truncate max-w-[220px]">{activeQuestion.conceptTag}</span>
                </>
              )}
            </div>
          </div>

          {/* Top-Right 3-Dots Question Details Trigger */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setOpenMenuId((cur) => (cur === activeQuestion.id ? null : activeQuestion.id))}
              aria-label="Question exam details"
              aria-expanded={isMenuOpen}
              title="Exam year, scheme, marks & repeat frequency"
              className={`min-w-[36px] min-h-[36px] p-1.5 rounded-lg border transition cursor-pointer flex items-center justify-center ${
                isMenuOpen
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
              }`}
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <div
                role="dialog"
                aria-label="Question Exam Information"
                className="absolute right-0 top-10 z-30 w-72 sm:w-80 rounded-xl border border-slate-700 bg-slate-950 shadow-2xl p-3.5 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="font-semibold text-slate-100">Question Exam Details</span>
                  <button
                    type="button"
                    onClick={() => setOpenMenuId(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Close details"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-400 shrink-0">Exam / Source</dt>
                    <dd className="text-slate-100 font-medium text-right">{meta.examOrSource}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-400 shrink-0">Year</dt>
                    <dd className="text-slate-100 font-mono tabular-nums text-right">{meta.year}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-400 shrink-0">Scheme / Pattern</dt>
                    <dd className="text-slate-100 text-right">{meta.scheme}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-400 shrink-0">Marks</dt>
                    <dd className="text-cyan-300 font-mono tabular-nums font-semibold text-right">
                      {meta.marks} Marks
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-400 shrink-0">Times Appeared</dt>
                    <dd className="text-slate-100 text-right">{meta.timesAppeared}</dd>
                  </div>
                </dl>

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-400">
                    {meta.provenanceType === 'verified_web' ? 'Verified web reference' : 'Exam-pattern synthesis'}
                  </span>
                  {meta.sourceUrl && (
                    <a
                      href={meta.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 font-medium whitespace-nowrap"
                    >
                      <span>Open Source</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Question Prompt */}
        <div className="text-sm sm:text-[15px] text-slate-100 leading-relaxed font-medium">
          <MathRenderer content={activeQuestion.question} />
        </div>

        {/* 1. MCQ Interactive Options */}
        {activeQuestion.format === 'mcq' && Array.isArray(activeQuestion.options) && (
          <div className="space-y-2">
            {activeQuestion.options.map((opt, idx) => {
              const hasAnswered = typeof mcqChosen === 'number';
              const isSelected = mcqChosen === idx;
              const isCorrectOption = idx === activeQuestion.correctIndex;
              const letter = String.fromCharCode(65 + idx);

              let btnStyle =
                'bg-slate-900/90 border-slate-800 text-slate-200 hover:border-cyan-500/60 hover:bg-slate-900';
              if (hasAnswered) {
                if (isCorrectOption) {
                  btnStyle = 'bg-emerald-950/55 border-emerald-500/70 text-emerald-100';
                } else if (isSelected && !isCorrectOption) {
                  btnStyle = 'bg-rose-950/55 border-rose-500/70 text-rose-100';
                } else {
                  btnStyle = 'bg-slate-950/60 border-slate-800/70 text-slate-500';
                }
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={hasAnswered}
                  onClick={() => handleSelectMcq(activeQuestion, idx)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-sm transition flex items-center justify-between gap-3 ${btnStyle} ${
                    hasAnswered ? 'cursor-default' : 'cursor-pointer'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="font-mono tabular-nums text-xs font-semibold text-cyan-300 mt-0.5 shrink-0">
                      {letter}.
                    </span>
                    <span className="leading-snug">{opt}</span>
                  </div>
                  {hasAnswered && isCorrectOption && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300 shrink-0 whitespace-nowrap">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Correct</span>
                    </span>
                  )}
                  {hasAnswered && isSelected && !isCorrectOption && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-300 shrink-0 whitespace-nowrap">
                      <AlertCircle className="w-4 h-4" />
                      <span>Incorrect</span>
                    </span>
                  )}
                </button>
              );
            })}

            {typeof mcqChosen === 'number' && (
              <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 text-xs text-slate-300 leading-relaxed space-y-1">
                <div className="font-semibold text-slate-100">Explanation</div>
                <p>{activeQuestion.explanation || activeQuestion.modelAnswer}</p>
              </div>
            )}
          </div>
        )}

        {/* 2. Written / Algorithm / Pseudocode / Code Answer Workspace */}
        {activeQuestion.format !== 'mcq' && (
          <div className="space-y-3">
            {activeQuestion.format === 'code' && (activeQuestion.sampleInput || activeQuestion.sampleOutput) && (
              <div className="px-3 py-2 rounded-lg bg-slate-950/80 border border-slate-800 text-xs font-mono text-slate-300 flex flex-wrap gap-4">
                {activeQuestion.language && (
                  <span>
                    Lang: <strong className="text-cyan-300">{activeQuestion.language}</strong>
                  </span>
                )}
                {activeQuestion.sampleInput && (
                  <span>
                    Input: <span className="text-slate-200">{activeQuestion.sampleInput}</span>
                  </span>
                )}
                {activeQuestion.sampleOutput && (
                  <span>
                    Expected: <span className="text-emerald-300">{activeQuestion.sampleOutput}</span>
                  </span>
                )}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`ans_${activeQuestion.id}`}
                  className="block text-xs font-semibold text-cyan-300"
                >
                  {activeQuestion.format === 'code'
                    ? `Write Your ${activeQuestion.language || 'Code'} Solution Here`
                    : activeQuestion.format === 'algorithm'
                      ? 'Write Your Step-by-Step Algorithm & Complexity Here'
                      : activeQuestion.format === 'pseudocode'
                        ? 'Write Your Structured Pseudocode Here'
                        : 'Write Your Answer Here (AI Will Grade Against Exam Rubric)'}
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {(textAnswers[activeQuestion.id] || '').trim().length} chars
                </span>
              </div>
              <textarea
                id={`ans_${activeQuestion.id}`}
                rows={activeQuestion.format === 'code' ? 10 : 7}
                value={textAnswers[activeQuestion.id] || ''}
                onChange={(e) =>
                  setTextAnswers((prev) => ({ ...prev, [activeQuestion.id]: e.target.value }))
                }
                placeholder={
                  activeQuestion.format === 'code'
                    ? 'Write clean, runnable code here...'
                    : activeQuestion.format === 'algorithm'
                      ? 'Step 1: Initialize...\nStep 2: ...\nTime Complexity: O(...)'
                      : activeQuestion.format === 'pseudocode'
                        ? 'PROCEDURE Solve(input)\n  FOR ...\n  RETURN ...\nEND PROCEDURE'
                        : 'Type your complete exam answer here (points, definitions, examples, or equations)...'
                }
                className={`w-full rounded-xl bg-[#070E1D] border border-cyan-500/35 focus:border-cyan-400 focus:outline-none p-3.5 text-slate-100 placeholder-slate-500 ${
                  activeQuestion.format === 'code' || activeQuestion.format === 'pseudocode'
                    ? 'font-mono text-xs sm:text-sm leading-relaxed min-h-[220px]'
                    : 'text-sm leading-relaxed min-h-[175px]'
                }`}
              />
            </div>

            {/* Action Buttons Row */}
            <div className="flex flex-wrap items-center gap-2">
              {activeQuestion.format === 'code' && (
                <button
                  type="button"
                  onClick={() => void handleRunCode(activeQuestion)}
                  disabled={isRunningCode || !(textAnswers[activeQuestion.id] || '').trim()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-45 border border-slate-700 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isRunningCode ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                  ) : (
                    <Play className="w-3.5 h-3.5 text-cyan-400" />
                  )}
                  <span>Run Code</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleValidateAnswer(activeQuestion)}
                disabled={isValidating || !(textAnswers[activeQuestion.id] || '').trim()}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {isValidating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>Validate with AI</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setRevealedModels((prev) => ({
                    ...prev,
                    [activeQuestion.id]: !prev[activeQuestion.id],
                  }))
                }
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
                <span>{isModelOpen ? 'Hide Model Answer' : 'Show Model Answer & Marking Points'}</span>
              </button>
            </div>

            {/* Code Execution Output */}
            {codeRunOut && (
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs font-mono space-y-1">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Execution Output</span>
                  </span>
                  <span className="tabular-nums">Exit: {codeRunOut.exitCode ?? 0}</span>
                </div>
                {codeRunOut.stdout && (
                  <pre className="text-emerald-300 whitespace-pre-wrap break-words">{codeRunOut.stdout}</pre>
                )}
                {codeRunOut.stderr && (
                  <pre className="text-rose-300 whitespace-pre-wrap break-words">{codeRunOut.stderr}</pre>
                )}
                {!codeRunOut.stdout && !codeRunOut.stderr && (
                  <span className="text-slate-500">(No output printed)</span>
                )}
              </div>
            )}

            {/* AI Validation Grading Result */}
            {activeValidation && (
              <div
                className={`rounded-lg border p-3.5 space-y-2.5 text-xs ${
                  activeValidation.verdict === 'correct'
                    ? 'bg-emerald-950/35 border-emerald-500/45'
                    : activeValidation.verdict === 'partial'
                      ? 'bg-amber-950/30 border-amber-500/45'
                      : 'bg-rose-950/35 border-rose-500/45'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
                    {activeValidation.verdict === 'correct' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <AlertCircle
                        className={`w-4 h-4 ${
                          activeValidation.verdict === 'partial' ? 'text-amber-400' : 'text-rose-400'
                        }`}
                      />
                    )}
                    <span>
                      {activeValidation.verdict === 'correct'
                        ? 'Strong Exam Answer'
                        : activeValidation.verdict === 'partial'
                          ? 'Partially Correct'
                          : 'Needs Improvement'}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-sm text-cyan-300">
                    {activeValidation.scoreAwarded} / {activeValidation.maxMarks} Marks
                  </span>
                </div>

                <p className="text-slate-200 leading-relaxed">{activeValidation.feedback}</p>

                {activeValidation.strengths.length > 0 && (
                  <div>
                    <div className="text-emerald-300 font-medium mb-1">What you got right</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                      {activeValidation.strengths.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeValidation.missingPoints.length > 0 && (
                  <div>
                    <div className="text-amber-300 font-medium mb-1">Missing points to reach full marks</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                      {activeValidation.missingPoints.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Collapsible Model Answer & Marking Points */}
            {isModelOpen && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 space-y-3 text-xs">
                <div>
                  <div className="font-semibold text-cyan-300 mb-1.5 flex items-center gap-1.5">
                    <Code2 className="w-3.5 h-3.5" />
                    <span>Model Answer / Solution</span>
                  </div>
                  <div className="text-slate-200 whitespace-pre-wrap leading-relaxed font-mono bg-slate-900/70 p-2.5 rounded-md border border-slate-800/80">
                    {activeQuestion.modelAnswer}
                  </div>
                </div>

                {Array.isArray(activeQuestion.markingPoints) && activeQuestion.markingPoints.length > 0 && (
                  <div>
                    <div className="font-semibold text-slate-200 mb-1">Exam Marking Points</div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {activeQuestion.markingPoints.map((pt, i) => (
                        <li key={i}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Per-Question Bottom Bar: Create More Based on Same Question + Prev/Next */}
        <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleMoreLikeThis(activeQuestion)}
            disabled={generatingMoreId === activeQuestion.id}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 hover:text-cyan-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            {generatingMoreId === activeQuestion.id ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CopyPlus className="w-3.5 h-3.5" />
            )}
            <span>Create More Based on This Question</span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              disabled={activeIndex === 0}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-200 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.min(questions.length - 1, i + 1))}
              disabled={activeIndex >= questions.length - 1}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-200 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Saved Retry Attempts History */}
        {Array.isArray(localTest.attempts) && localTest.attempts.length > 0 && (
          <div className="pt-2 border-t border-slate-800/60">
            <button
              type="button"
              onClick={() => setShowPastAttempts((v) => !v)}
              className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {showPastAttempts ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span className="font-mono tabular-nums">
                Saved Retry History ({localTest.attempts.length} attempt
                {localTest.attempts.length === 1 ? '' : 's'})
              </span>
            </button>

            {showPastAttempts && (
              <div className="mt-2 space-y-1.5 text-xs font-mono tabular-nums">
                {localTest.attempts.map((att, idx) => (
                  <div
                    key={att.attemptId || idx}
                    className="flex items-center justify-between px-3 py-1.5 rounded-md bg-slate-950/70 border border-slate-800/80 text-slate-300"
                  >
                    <span>
                      Attempt #{localTest.attempts.length - idx} · {att.answeredCount}/
                      {att.totalQuestions} answered
                    </span>
                    <span className="text-cyan-300 font-semibold">
                      {att.scoreAwarded} / {att.totalMarks} Marks
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
