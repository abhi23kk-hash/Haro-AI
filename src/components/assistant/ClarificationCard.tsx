import React, { useRef, useState } from 'react';
import { Check, HelpCircle, Send, X } from 'lucide-react';
import type { ClarificationData } from '../../types';

interface ClarificationCardProps {
  clarification: ClarificationData;
  title?: string;
  onSubmitClarification?: (resolvedQuery: string, isCustomInput?: boolean) => void;
}

export const ClarificationCard: React.FC<ClarificationCardProps> = ({
  clarification,
  title,
  onSubmitClarification,
}) => {
  const [customText, setCustomText] = useState('');
  const [rejectedGuess, setRejectedGuess] = useState(false);
  const [submittedChoice, setSubmittedChoice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleConfirmYes = () => {
    if (submittedChoice || !onSubmitClarification) return;
    const target = (clarification.confirmQuery || clarification.understoodAs || '').trim();
    if (!target) return;
    setSubmittedChoice(`Yes — ${clarification.understoodAs || target}`);
    onSubmitClarification(target);
  };

  const handleClickNo = () => {
    if (submittedChoice) return;
    setRejectedGuess(true);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
  };

  const handlePickOption = (label: string, query: string) => {
    if (submittedChoice || !onSubmitClarification) return;
    setSubmittedChoice(label);
    onSubmitClarification(query);
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customText.trim();
    if (!cleaned || submittedChoice || !onSubmitClarification) return;
    setSubmittedChoice(cleaned);
    onSubmitClarification(cleaned, true);
    setCustomText('');
  };

  return (
    <div className="w-full my-2.5 rounded-xl border border-[#1E3356] bg-slate-950/90 p-4 space-y-3.5">
      <div className="flex items-start gap-2.5">
        <HelpCircle className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 space-y-0.5">
          <h4 className="text-sm font-semibold text-slate-100">
            {title || 'Clarify What You Wanted'}
          </h4>
          <p className="text-xs text-slate-300 leading-relaxed">
            {clarification.question}
          </p>
        </div>
      </div>

      {clarification.understoodAs && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/75 px-3.5 py-2.5 space-y-1">
          <div className="text-[11px] font-medium text-slate-400">
            Understood as
          </div>
          <div className="text-sm font-medium text-slate-100">
            {clarification.understoodAs}
          </div>
        </div>
      )}

      {submittedChoice ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
          <div className="flex items-center gap-2 min-w-0">
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="truncate">Confirmed: {submittedChoice}</span>
          </div>
        </div>
      ) : (
        <>
          {clarification.confirmQuery && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmYes}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Yes, proceed</span>
              </button>

              <button
                type="button"
                onClick={handleClickNo}
                className={`min-h-[40px] px-4 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                  rejectedGuess
                    ? 'bg-slate-800 border-cyan-400/60 text-cyan-200'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                }`}
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>No, let me specify</span>
              </button>
            </div>
          )}

          {clarification.options && clarification.options.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-400">
                Or pick an option
              </div>
              <div className="flex flex-wrap gap-2">
                {clarification.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handlePickOption(opt.label, opt.query)}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#12213D] hover:bg-[#192E54] border border-[#1E3356] hover:border-cyan-400/60 text-slate-200 hover:text-cyan-100 text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {clarification.allowCustomInput !== false && (
            <form onSubmit={handleCustomSubmit} className="space-y-1.5 pt-1">
              {(rejectedGuess || clarification.missingInfoHint) && (
                <div className="text-[11px] text-cyan-300">
                  {rejectedGuess
                    ? 'Please enter what exactly you wanted below:'
                    : clarification.missingInfoHint}
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  placeholder="Type what exactly you wanted..."
                  aria-label="Type what exactly you wanted"
                  className="flex-1 min-h-[40px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/50 transition"
                />
                <button
                  type="submit"
                  disabled={!customText.trim()}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-100 hover:text-white border border-slate-700 hover:border-cyan-500 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send</span>
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
};
