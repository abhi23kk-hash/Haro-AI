import React, { useMemo, useState } from 'react';
import { ClipboardList, Loader2, Minus, Plus, AlertCircle } from 'lucide-react';
import type { ExamCountsConfig, ExamSetupConfig, SavedExamTest } from '../../types';
import { ExamTestCard } from './ExamTestCard';

interface ExamSetupCardProps {
  setup: ExamSetupConfig;
  title?: string;
  onTestGenerated?: (test: SavedExamTest, introText: string) => void;
  onSavedTestsChanged?: () => void;
  onOpenFollowUpTest?: (newTest: SavedExamTest) => void;
}

const MAX_QUESTIONS = 10;

const EXAM_FOCUS_OPTIONS = [
  'Universal (Exam & Interview)',
  'VTU',
  'GATE',
  'KCET',
  'Technical Interview',
  'JEE',
];

const FORMAT_FIELDS: Array<{
  key: keyof ExamCountsConfig;
  label: string;
  hint: string;
}> = [
  { key: 'mcq', label: 'MCQ', hint: 'Multiple choice (1–2 marks)' },
  { key: 'written', label: 'Answer the Following', hint: 'Structured theory (5–8 marks)' },
  { key: 'algorithm', label: 'Algorithm', hint: 'Stepwise design & complexity' },
  { key: 'pseudocode', label: 'Pseudocode', hint: 'Formal procedural trace' },
  { key: 'code', label: 'Code', hint: 'Runnable programming problem' },
];

export const ExamSetupCard: React.FC<ExamSetupCardProps> = ({
  setup,
  title,
  onTestGenerated,
  onSavedTestsChanged,
  onOpenFollowUpTest,
}) => {
  const [topic, setTopic] = useState(setup.topic || '');
  const [examFocus, setExamFocus] = useState(setup.examFocus || 'Universal (Exam & Interview)');
  const [counts, setCounts] = useState<ExamCountsConfig>(() => ({
    mcq: setup.counts?.mcq ?? 3,
    written: setup.counts?.written ?? 2,
    algorithm: setup.counts?.algorithm ?? 0,
    pseudocode: setup.counts?.pseudocode ?? 0,
    code: setup.counts?.code ?? 1,
  }));

  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedTest, setGeneratedTest] = useState<SavedExamTest | null>(null);

  const totalSelected = useMemo(
    () => counts.mcq + counts.written + counts.algorithm + counts.pseudocode + counts.code,
    [counts]
  );

  const remainingSlots = Math.max(0, MAX_QUESTIONS - totalSelected);

  const updateCount = (key: keyof ExamCountsConfig, delta: number) => {
    setCounts((prev) => {
      const current = prev[key] || 0;
      if (delta < 0) {
        return { ...prev, [key]: Math.max(0, current + delta) };
      }
      const sum = prev.mcq + prev.written + prev.algorithm + prev.pseudocode + prev.code;
      const avail = MAX_QUESTIONS - sum;
      if (avail <= 0) return prev;
      return { ...prev, [key]: Math.min(MAX_QUESTIONS, current + Math.min(delta, avail)) };
    });
  };

  const applyPreset = (preset: ExamCountsConfig) => {
    setCounts(preset);
    setError(null);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTopic = topic.trim();
    if (!cleanTopic) {
      setError('Please enter a topic for your test.');
      return;
    }
    if (totalSelected < 1 || totalSelected > MAX_QUESTIONS) {
      setError('Select between 1 and 10 total questions.');
      return;
    }

    setIsGenerating(true);
    setError(null);
    try {
      const res = await fetch('/api/tests/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: 'default',
          topic: cleanTopic,
          examFocus,
          counts,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.test) {
        throw new Error(data?.error || 'Failed to prepare your test.');
      }
      setGeneratedTest(data.test);
      onSavedTestsChanged?.();
      onTestGenerated?.(data.test, data.introText || '');
    } catch (err: any) {
      setError(err?.message || 'Could not generate test. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  if (generatedTest) {
    return (
      <ExamTestCard
        test={generatedTest}
        onSavedTestsChanged={onSavedTestsChanged}
        onOpenFollowUpTest={onOpenFollowUpTest}
      />
    );
  }

  return (
    <form
      onSubmit={handleGenerate}
      className="w-full my-2.5 rounded-xl border border-slate-800 bg-[#0D182E] shadow-xl overflow-hidden"
    >
      {/* Card Header */}
      <div className="px-4 py-3.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <ClipboardList className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-100 truncate">
            {title || 'Configure Exam & Interview Test'}
          </h3>
        </div>
        <div className="text-xs font-mono tabular-nums text-cyan-300 whitespace-nowrap shrink-0">
          {totalSelected} / {MAX_QUESTIONS} Qs
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Topic Field */}
        <div>
          <label htmlFor="exam_topic_input" className="block text-xs font-medium text-slate-300 mb-1.5">
            Topic or Subject
          </label>
          <input
            id="exam_topic_input"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g., Operating Systems Deadlocks, Binary Search Trees, Thermodynamics..."
            className="w-full rounded-lg bg-slate-950 border border-slate-700/80 focus:border-cyan-400 focus:outline-none px-3 py-2 text-sm text-slate-100 placeholder-slate-500"
          />
        </div>

        {/* Exam Focus Selector */}
        <div>
          <div className="text-xs font-medium text-slate-300 mb-1.5">Exam or Interview Standard</div>
          <div className="flex flex-wrap gap-1.5">
            {EXAM_FOCUS_OPTIONS.map((opt) => {
              const active = examFocus === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setExamFocus(opt)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-slate-900/80 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>

        {/* Question Type Steppers (0-10 max combined) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Question Mix (0–10 total combined)</span>
            <span className="font-mono tabular-nums text-slate-400">
              {remainingSlots} slot{remainingSlots === 1 ? '' : 's'} left
            </span>
          </div>

          <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-slate-950/60">
            {FORMAT_FIELDS.map((field) => {
              const val = counts[field.key] || 0;
              return (
                <div
                  key={field.key}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100">{field.label}</div>
                    <div className="text-[11px] text-slate-400 truncate">{field.hint}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateCount(field.key, -1)}
                      disabled={val <= 0}
                      aria-label={`Decrease ${field.label}`}
                      className="w-9 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-35 border border-slate-700 text-slate-200 flex items-center justify-center transition cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center font-mono tabular-nums text-sm font-semibold text-slate-100">
                      {val}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCount(field.key, 1)}
                      disabled={remainingSlots <= 0}
                      aria-label={`Increase ${field.label}`}
                      className="w-9 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-35 border border-slate-700 text-slate-200 flex items-center justify-center transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Presets + Submit */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                applyPreset({ mcq: 3, written: 4, algorithm: 1, pseudocode: 1, code: 1 })
              }
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs transition cursor-pointer whitespace-nowrap"
            >
              Exam Mix (3+4+1+1+1)
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset({ mcq: 5, written: 0, algorithm: 0, pseudocode: 0, code: 0 })
              }
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs transition cursor-pointer whitespace-nowrap"
            >
              5 MCQs
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset({ mcq: 2, written: 0, algorithm: 1, pseudocode: 0, code: 2 })
              }
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs transition cursor-pointer whitespace-nowrap"
            >
              Coding Round (2+1+2)
            </button>
          </div>

          <button
            type="submit"
            disabled={isGenerating || totalSelected < 1}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950 text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Searching & Preparing Test...</span>
              </>
            ) : (
              <span>Prepare Exam Test ({totalSelected})</span>
            )}
          </button>
        </div>

        {error && (
          <div className="px-3 py-2 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </form>
  );
};
