import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  HelpCircle,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Volume2,
  XCircle,
} from 'lucide-react';
import type { QuizDeckData } from '../../types';

interface QuizFlashcardCardProps {
  quiz: QuizDeckData;
  onSpeakText?: (text: string) => void;
  onAskFollowUp?: (prompt: string) => void;
}

export const QuizFlashcardCard: React.FC<QuizFlashcardCardProps> = ({
  quiz,
  onSpeakText,
  onAskFollowUp,
}) => {
  const cards = Array.isArray(quiz?.cards) ? quiz.cards : [];
  const [mode, setMode] = useState<'quiz' | 'flashcard'>('quiz');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [showHint, setShowHint] = useState<Record<string, boolean>>({});
  const [isFlipped, setIsFlipped] = useState(false);

  if (cards.length === 0) return null;

  const safeIdx = Math.min(currentIndex, cards.length - 1);
  const activeCard = cards[safeIdx];
  const selectedIdx = selectedAnswers[activeCard.id];
  const isAnswered = typeof selectedIdx === 'number';
  const isCorrect = isAnswered && selectedIdx === activeCard.correctIndex;

  const answeredCount = Object.keys(selectedAnswers).length;
  const correctCount = cards.reduce((acc, c) => {
    const picked = selectedAnswers[c.id];
    return typeof picked === 'number' && picked === c.correctIndex ? acc + 1 : acc;
  }, 0);

  const missedTags = Array.from(
    new Set(
      cards
        .filter((c) => {
          const picked = selectedAnswers[c.id];
          return typeof picked === 'number' && picked !== c.correctIndex;
        })
        .map((c) => c.conceptTag || quiz.topic)
    )
  );

  const handleSelectOption = (optIdx: number) => {
    if (isAnswered) return;
    setSelectedAnswers((prev) => ({ ...prev, [activeCard.id]: optIdx }));
    const correct = optIdx === activeCard.correctIndex;

    void fetch('/api/quiz/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'default',
        topic: quiz.topic,
        correct,
        conceptTag: activeCard.conceptTag,
        question: activeCard.question,
      }),
    }).catch(() => {});
  };

  const goToCard = (nextIdx: number) => {
    setCurrentIndex(Math.max(0, Math.min(cards.length - 1, nextIdx)));
    setIsFlipped(false);
  };

  const resetDeck = () => {
    setSelectedAnswers({});
    setShowHint({});
    setCurrentIndex(0);
    setIsFlipped(false);
  };

  return (
    <div className="w-full my-2.5 rounded-xl overflow-hidden border border-cyan-500/35 bg-slate-950/95 shadow-xl">
      {/* Clean Header & Unboxed Metadata */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-900/90 border-b border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="truncate">{quiz.topic}</span>
          </div>
          <p className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
            Card {safeIdx + 1} of {cards.length} &middot; Score {correctCount}/{answeredCount || cards.length}
            {quiz.adaptiveNote ? ` · ${quiz.adaptiveNote}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="flex items-center rounded-lg bg-slate-800/90 p-0.5 border border-slate-700/70"
            role="tablist"
            aria-label="Tutor Mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'quiz'}
              onClick={() => setMode('quiz')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                mode === 'quiz'
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Quiz
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'flashcard'}
              onClick={() => {
                setMode('flashcard');
                setIsFlipped(false);
              }}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                mode === 'flashcard'
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Flashcards
            </button>
          </div>

          {onSpeakText && (
            <button
              type="button"
              onClick={() =>
                onSpeakText(
                  mode === 'quiz'
                    ? `${activeCard.question}. Options: ${activeCard.options
                        .map((o, i) => `${String.fromCharCode(65 + i)}, ${o}`)
                        .join('. ')}`
                    : isFlipped
                      ? activeCard.flashcardBack
                      : activeCard.flashcardFront
                )
              }
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-[11px] font-medium flex items-center gap-1 cursor-pointer transition"
              title="Hear this card aloud"
            >
              <Volume2 className="w-3 h-3" />
              <span className="hidden sm:inline">Test Aloud</span>
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="p-4 space-y-3.5">
        {mode === 'quiz' ? (
          <>
            <div className="space-y-1.5">
              {activeCard.conceptTag && (
                <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-300/90">
                  {activeCard.conceptTag}
                </div>
              )}
              <p className="text-sm sm:text-[15px] font-medium text-slate-100 leading-relaxed">
                {activeCard.question}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {activeCard.options.map((opt, idx) => {
                const letter = String.fromCharCode(65 + idx);
                const isThisSelected = selectedIdx === idx;
                const isThisCorrect = idx === activeCard.correctIndex;

                let btnStyle =
                  'bg-slate-900/90 hover:bg-slate-800/90 border-slate-800 hover:border-cyan-500/50 text-slate-200';
                if (isAnswered) {
                  if (isThisCorrect) {
                    btnStyle = 'bg-emerald-950/60 border-emerald-500/60 text-emerald-100';
                  } else if (isThisSelected) {
                    btnStyle = 'bg-rose-950/60 border-rose-500/60 text-rose-100';
                  } else {
                    btnStyle = 'bg-slate-900/40 border-slate-800/60 text-slate-500';
                  }
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handleSelectOption(idx)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs sm:text-sm flex items-center justify-between gap-2.5 transition ${
                      isAnswered ? 'cursor-default' : 'cursor-pointer'
                    } ${btnStyle}`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 shrink-0 mt-0.5">
                        {letter}
                      </span>
                      <span className="leading-snug">{opt}</span>
                    </div>
                    {isAnswered && isThisCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-label="Correct option" />
                    )}
                    {isAnswered && isThisSelected && !isThisCorrect && (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" aria-label="Incorrect option" />
                    )}
                  </button>
                );
              })}
            </div>

            {activeCard.hint && !isAnswered && (
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setShowHint((prev) => ({ ...prev, [activeCard.id]: !prev[activeCard.id] }))
                  }
                  className="text-xs text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  <span>{showHint[activeCard.id] ? 'Hide Hint' : 'Need a Hint?'}</span>
                </button>
                {showHint[activeCard.id] && (
                  <p className="mt-1.5 text-xs text-amber-200/90 bg-amber-950/35 border border-amber-500/30 rounded-lg px-3 py-2">
                    {activeCard.hint}
                  </p>
                )}
              </div>
            )}

            {isAnswered && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-2 ${
                  isCorrect
                    ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-100'
                    : 'bg-rose-950/35 border-rose-500/40 text-rose-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold flex items-center gap-1.5">
                    {isCorrect ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <span>Spot on!</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-4 h-4 text-rose-400" />
                        <span>Not quite — saved for quick revision</span>
                      </>
                    )}
                  </div>
                  {onAskFollowUp && !isCorrect && (
                    <button
                      type="button"
                      onClick={() =>
                        onAskFollowUp(
                          `Explain simply why "${activeCard.options[activeCard.correctIndex]}" is right for: ${activeCard.question}`
                        )
                      }
                      className="px-2 py-1 rounded-md bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-cyan-300 text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <HelpCircle className="w-3 h-3" />
                      <span>Explain Simpler</span>
                    </button>
                  )}
                </div>
                <p className="text-slate-200 leading-relaxed">{activeCard.explanation}</p>
              </div>
            )}
          </>
        ) : (
          /* Flashcard Flip View */
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setIsFlipped((f) => !f)}
              className="w-full min-h-[155px] p-5 rounded-xl border border-cyan-500/35 bg-gradient-to-b from-slate-900 to-slate-950 hover:border-cyan-400/60 transition flex flex-col items-center justify-center text-center gap-3 cursor-pointer"
            >
              <span className="text-[11px] font-mono uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                {isFlipped ? 'Answer & Key Insight (Click to flip)' : 'Prompt (Click to reveal)'}
              </span>
              <p className="text-sm sm:text-base font-medium text-slate-100 leading-relaxed max-w-lg">
                {isFlipped ? activeCard.flashcardBack : activeCard.flashcardFront}
              </p>
            </button>

            {isFlipped && onAskFollowUp && (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onAskFollowUp(
                      `Give me one concrete example of ${activeCard.conceptTag || activeCard.flashcardFront}`
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-[11px] cursor-pointer transition"
                >
                  Show concrete example
                </button>
              </div>
            )}
          </div>
        )}

        {/* Footer Navigation & Summary */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => goToCard(safeIdx - 1)}
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-200 text-xs flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={safeIdx >= cards.length - 1}
              onClick={() => goToCard(safeIdx + 1)}
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-200 text-xs flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {answeredCount === cards.length && onAskFollowUp && (
              <button
                type="button"
                onClick={() =>
                  onAskFollowUp(
                    missedTags.length > 0
                      ? `Quiz me again focusing on my weak areas: ${missedTags.join(', ')}`
                      : `Give me a harder quiz on ${quiz.topic}`
                  )
                }
                className="min-h-[36px] px-3 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-medium cursor-pointer transition"
              >
                {missedTags.length > 0 ? 'Drill Weak Areas' : 'Harder Quiz'}
              </button>
            )}
            <button
              type="button"
              onClick={resetDeck}
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs flex items-center gap-1 cursor-pointer transition"
              title="Restart this deck"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
