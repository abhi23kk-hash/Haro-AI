import React from 'react';
import { History, Settings, Volume2 } from 'lucide-react';
import { AssistantState } from '../../types';

interface HeaderProps {
  onOpenSettings: () => void;
  onTriggerGreeting: () => void;
  onOpenHistory?: () => void;
  savedCount?: number;
  assistantState: AssistantState;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenSettings,
  onTriggerGreeting,
  onOpenHistory,
  savedCount = 0,
  assistantState,
}) => {
  const statusText =
    assistantState === 'LISTENING'
      ? 'Listening'
      : assistantState === 'SPEAKING' || assistantState === 'GREETING'
        ? 'Speaking'
        : assistantState === 'PROCESSING'
          ? 'Thinking'
          : assistantState === 'CONNECTING'
            ? 'Connecting'
            : 'Idle · Ready';

  const statusTone =
    assistantState === 'LISTENING'
      ? 'text-emerald-400'
      : assistantState === 'SPEAKING' || assistantState === 'GREETING'
        ? 'text-cyan-400'
        : assistantState === 'PROCESSING' || assistantState === 'CONNECTING'
          ? 'text-amber-400'
          : 'text-slate-400';

  return (
    <header className="w-full border-b border-[#1E3356] bg-[#0D182E]/95 backdrop-blur-md sticky top-0 z-40">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Zone 1: Brand Wordmark & Live State */}
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <span className="text-lg font-bold tracking-tight text-slate-100">Haro</span>
          <span className="text-slate-600" aria-hidden="true">
            &middot;
          </span>
          <span className={`text-xs font-medium ${statusTone}`}>{statusText}</span>
        </div>

        {/* Zone 2: Direct Actions */}
        <div className="flex items-center gap-2.5 shrink-0">
          {onOpenHistory && (
            <button
              type="button"
              onClick={onOpenHistory}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-[#12213D] hover:border-[#22D3EE] text-slate-300 hover:text-white border border-[#1E3356] text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="History and Saved Notes"
              title="Saved Chats & Study Notes"
            >
              <History className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">
                History &amp; Notes{savedCount > 0 ? ` (${savedCount})` : ''}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-[#12213D] hover:border-[#22D3EE] text-slate-300 hover:text-white border border-[#1E3356] text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            aria-label="Voice Settings"
            title="Voice Settings"
          >
            <Settings className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Voice Settings</span>
          </button>

          <button
            type="button"
            onClick={onTriggerGreeting}
            title="सुप्रभात! मेरे भारतवासियों, आज मैं आपसे कुछ कहना चाहता हूँ…"
            className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-semibold text-[#04101E] bg-[#22D3EE] hover:bg-[#06B6D4] rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>मेरे भारतवासियों…</span>
          </button>
        </div>
      </div>
    </header>
  );
};
