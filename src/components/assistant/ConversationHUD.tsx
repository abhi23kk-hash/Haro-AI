import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  Send,
  Mic,
  MicOff,
  Paperclip,
  ExternalLink,
  Sparkles,
  Volume2,
  Square,
  AlertTriangle,
  Activity,
  MessageSquarePlus,
  CornerDownRight,
  Play,
  X,
  History,
  Download,
  Printer,
  BookmarkPlus,
  BookmarkCheck,
} from 'lucide-react';
import { ChatMessage, AssistantState, InterruptedSpeechContext } from '../../types';
import { VisualResponseCard } from './VisualResponseCard';
import { MathRenderer } from './MathRenderer';

interface ConversationHUDProps {
  messages: ChatMessage[];
  state: AssistantState;
  interimTranscript: string;
  audioLevel?: number;
  isNoiseFilterActive?: boolean;
  onToggleNoiseFilter?: () => void;
  onSendMessage: (text: string) => void;
  onInterrupt: () => void;
  onOpenUpload: () => void;
  isHandsFree: boolean;
  onToggleHandsFree: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  onStartListening?: () => void;
  micPermissionDenied?: boolean;
  isMicAvailable?: boolean;
  userName: string;
  onSpeakMessage?: (text: string, visualContent?: any, language?: string) => void;
  onClearConversation?: () => void;
  pausedTopic?: InterruptedSpeechContext | null;
  onResumeTopic?: () => void;
  onDismissPausedTopic?: () => void;
  onOpenHistory?: () => void;
  savedSessionsCount?: number;
  onSaveMessageAsNote?: (message: ChatMessage) => void;
  savedMessageIds?: Set<string>;
  onExportMarkdown?: () => void;
  onExportPdf?: () => void;
}

const STARTER_PROMPTS = [
  'What is happening in tech today?',
  'Explain quantum computing simply',
  'Tell me an inspiring story',
];

export const ConversationHUD: React.FC<ConversationHUDProps> = ({
  messages,
  state,
  interimTranscript,
  audioLevel = 0,
  onSendMessage,
  onInterrupt,
  onOpenUpload,
  isMuted,
  onToggleMute,
  onStartListening,
  micPermissionDenied = false,
  onSpeakMessage,
  onClearConversation,
  pausedTopic,
  onResumeTopic,
  onDismissPausedTopic,
  onOpenHistory,
  savedSessionsCount = 0,
  onSaveMessageAsNote,
  savedMessageIds,
  onExportMarkdown,
  onExportPdf,
}) => {
  const [inputText, setInputText] = useState('');
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, interimTranscript, state]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    onSendMessage(inputText.trim());
    setInputText('');
  };

  const latestAssistantMessage = messages.filter((m) => m.role === 'assistant').slice(-1)[0];
  const hasUserAsked = messages.some((m) => m.role === 'user');
  const activeFollowUps =
    !latestAssistantMessage?.isStreaming && latestAssistantMessage?.followUps?.length
      ? latestAssistantMessage.followUps
      : !hasUserAsked
        ? STARTER_PROMPTS
        : [];

  return (
    <div className="w-full flex flex-col">
      {/* Mic Permission Warning Banner if blocked */}
      {micPermissionDenied && (
        <div className="w-full mb-3 p-3.5 rounded-xl bg-rose-950/70 border border-rose-500/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-rose-200 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              <strong>Microphone access blocked:</strong> Allow Microphone in your browser site settings, then tap Retry.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onStartListening && (
              <button
                type="button"
                onClick={onStartListening}
                className="px-3 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-medium transition cursor-pointer"
              >
                Allow &amp; Retry
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Interactive Conversation Panel */}
      <div className="w-full bg-[#0D182E] border border-[#1E3356] rounded-2xl p-4 sm:p-5 mb-3 shadow-xl flex flex-col">
        {/* Status Header */}
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800/80 pb-3 mb-3 text-xs font-mono text-slate-400">
          <div className="flex items-center gap-2">
            <Activity
              className={`w-3.5 h-3.5 shrink-0 ${
                state === 'LISTENING'
                  ? 'text-cyan-400'
                  : state === 'SPEAKING' || state === 'GREETING'
                    ? 'text-emerald-400'
                    : state === 'PROCESSING'
                      ? 'text-amber-400'
                      : 'text-slate-500'
              }`}
            />
            <span className="text-slate-200 font-medium">
              {state === 'LISTENING'
                ? 'LIVE LISTENING'
                : state === 'SPEAKING' || state === 'GREETING'
                  ? 'MODI SPEAKING'
                  : state === 'PROCESSING'
                    ? 'MODI THINKING'
                    : 'CONVERSATION'}
            </span>
            {state === 'LISTENING' && (
              <div
                className="flex items-center gap-0.5 ml-1.5 px-1.5 py-0.5 rounded bg-cyan-950/40 border border-cyan-500/20"
                title="Live microphone input level"
              >
                {[0.4, 0.9, 0.5, 1.0, 0.6].map((scale, idx) => (
                  <span
                    key={idx}
                    className="w-1 bg-cyan-400 rounded-sm transition-all duration-75"
                    style={{
                      height: `${Math.max(4, Math.min(18, (audioLevel || 0) * 35 * scale + 4))}px`,
                      opacity: (audioLevel || 0) > 0.04 ? 1 : 0.35,
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(state === 'SPEAKING' || state === 'GREETING') && (
              <button
                type="button"
                onClick={onInterrupt}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[11px] font-medium flex items-center gap-1 hover:bg-amber-500/30 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-3 h-3 fill-amber-300" />
                <span>Stop Voice</span>
              </button>
            )}

            {state !== 'LISTENING' && state !== 'SPEAKING' && state !== 'PROCESSING' && onStartListening && (
              <button
                type="button"
                onClick={onStartListening}
                className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 text-[11px] font-medium flex items-center gap-1 hover:bg-cyan-500/25 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Mic className="w-3 h-3 text-cyan-400" />
                <span>Talk Live</span>
              </button>
            )}

            {onOpenHistory && (
              <button
                type="button"
                onClick={onOpenHistory}
                className="px-2.5 py-1 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700 text-[11px] font-medium flex items-center gap-1 hover:bg-slate-700 hover:text-cyan-200 transition whitespace-nowrap shrink-0 cursor-pointer"
                title="Open saved chats and study notes"
              >
                <History className="w-3 h-3 text-cyan-400" />
                <span>History{savedSessionsCount > 0 ? ` (${savedSessionsCount})` : ''}</span>
              </button>
            )}

            {hasUserAsked && onExportMarkdown && (
              <button
                type="button"
                onClick={onExportMarkdown}
                className="px-2 py-1 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700 text-[11px] font-medium flex items-center gap-1 hover:bg-slate-700 hover:text-cyan-200 transition whitespace-nowrap shrink-0 cursor-pointer"
                title="Export conversation as Markdown study notes"
              >
                <Download className="w-3 h-3 text-cyan-400" />
                <span>.md</span>
              </button>
            )}

            {hasUserAsked && onExportPdf && (
              <button
                type="button"
                onClick={onExportPdf}
                className="px-2 py-1 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700 text-[11px] font-medium flex items-center gap-1 hover:bg-slate-700 hover:text-cyan-200 transition whitespace-nowrap shrink-0 cursor-pointer"
                title="Export conversation as PDF study notes"
              >
                <Printer className="w-3 h-3 text-cyan-400" />
                <span>PDF</span>
              </button>
            )}

            {hasUserAsked && onClearConversation && (
              <button
                type="button"
                onClick={onClearConversation}
                className="px-2.5 py-1 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700 text-[11px] font-medium flex items-center gap-1 hover:bg-slate-700 transition whitespace-nowrap shrink-0 cursor-pointer"
                title="Start a fresh conversation"
              >
                <MessageSquarePlus className="w-3 h-3" />
                <span>New Chat</span>
              </button>
            )}
          </div>
        </div>

        {/* Full Interactive Conversation Stream (never hidden behind a collapsed drawer) */}
        <div
          ref={scrollContainerRef}
          className="space-y-4 max-h-[54vh] min-h-[240px] overflow-y-auto pr-1 scroll-smooth"
        >
          {messages.length === 0 && (
            <div className="rounded-xl bg-slate-900/50 border border-slate-800/80 p-4 text-slate-200">
              <p className="text-base font-normal">Hello! How are you? Ask me anything.</p>
              <p className="text-xs text-slate-400 mt-1">
                Speak aloud or type any question — world affairs, science, history, math, coding, languages, or daily life.
              </p>
            </div>
          )}

          {messages.map((m, idx) => {
            const isUser = m.role === 'user';
            const isLatestAssistant = !isUser && idx === messages.length - 1;
            const isActiveSpeaking =
              isLatestAssistant && (state === 'SPEAKING' || state === 'GREETING');

            if (isUser) {
              return (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-cyan-950/60 border border-cyan-500/35 px-4 py-2.5 text-slate-100 text-sm sm:text-base shadow-sm space-y-2">
                    <div className="text-[10px] font-mono text-cyan-400/90 mb-0.5 uppercase tracking-wider">
                      You
                    </div>
                    {m.visualContent?.type === 'image' && m.visualContent.imageUrl && (
                      <div className="rounded-xl overflow-hidden border border-cyan-500/30 bg-slate-950/60 max-w-xs">
                        <img
                          src={m.visualContent.imageUrl}
                          alt={m.visualContent.title || 'Uploaded image'}
                          className="max-h-56 w-auto object-contain block"
                        />
                      </div>
                    )}
                    <p className="leading-relaxed whitespace-pre-wrap">{m.text}</p>
                  </div>
                </div>
              );
            }

            return (
              <div key={m.id} className="flex justify-start">
                <div className="w-full rounded-2xl rounded-tl-sm bg-slate-900/75 border border-slate-800/90 px-4 py-3.5 text-slate-100 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-emerald-400 uppercase tracking-wider font-semibold">
                      Modi
                    </span>
                    <div className="flex items-center gap-2">
                      {onSaveMessageAsNote && (m.text.trim() || m.visualContent) && !m.isStreaming && m.id !== 'greeting_msg' && (
                        <button
                          type="button"
                          onClick={() => onSaveMessageAsNote(m)}
                          className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                            savedMessageIds?.has(m.id)
                              ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                              : 'bg-slate-800/70 hover:bg-slate-800 border-slate-700 text-slate-300 hover:text-cyan-200'
                          }`}
                          title="Save this explanation and visual artifact to Study Notes"
                        >
                          {savedMessageIds?.has(m.id) ? (
                            <>
                              <BookmarkCheck className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Saved</span>
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="w-3.5 h-3.5 text-cyan-400" />
                              <span>Save Note</span>
                            </>
                          )}
                        </button>
                      )}
                      {onSpeakMessage && m.text.trim() && !m.isStreaming && (
                        <button
                          type="button"
                          onClick={() => onSpeakMessage(m.text, m.visualContent, m.language)}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-300 hover:text-cyan-100 border border-cyan-500/30 text-[11px] font-medium transition cursor-pointer whitespace-nowrap shrink-0"
                          title="Play Modi's full answer aloud"
                        >
                          <Volume2
                            className={`w-3.5 h-3.5 ${
                              isActiveSpeaking ? 'text-emerald-400' : 'text-cyan-400'
                            }`}
                          />
                          <span>{isActiveSpeaking ? 'Speaking...' : 'Hear aloud'}</span>
                        </button>
                      )}
                      <span className="text-[10px] font-mono text-slate-500">
                        {new Date(m.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Full answer text (streams live as chunks arrive) */}
                  <div className="text-slate-100 text-[15px] sm:text-base leading-relaxed font-normal">
                    {m.text ? (
                      <MathRenderer content={m.text} />
                    ) : (
                      <span className="inline-flex items-center gap-2 text-cyan-300 text-sm">
                        <Sparkles className="w-4 h-4 animate-spin text-cyan-400" />
                        <span>Thinking...</span>
                      </span>
                    )}
                    {m.isStreaming && m.text && (
                      <span className="inline-block w-2 h-4 ml-1 align-middle bg-cyan-400 animate-pulse rounded-xs" />
                    )}
                  </div>

                  {/* Visual Companion (Math card, Code, Tables, Links, Generated Images) */}
                  {m.visualContent && (
                    <div className="pt-1">
                      <VisualResponseCard
                        content={m.visualContent}
                        onRetryImage={(p) => onSendMessage(`Generate an image of ${p}`)}
                        onRequestCustomSimulation={(promptText) => onSendMessage(promptText)}
                      />
                    </div>
                  )}

                  {/* Clickable Web Citations */}
                  {m.citations && m.citations.length > 0 && (
                    <div className="pt-1 flex flex-wrap gap-2 items-center text-xs text-slate-400">
                      <span className="text-slate-500">Sources:</span>
                      {m.citations
                        .filter((cite) => {
                          try {
                            const u = new URL(cite.url);
                            return u.protocol === 'http:' || u.protocol === 'https:';
                          } catch {
                            return false;
                          }
                        })
                        .map((cite, cIdx) => (
                          <a
                            key={cIdx}
                            href={cite.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-cyan-300 transition text-[11px]"
                          >
                            <span>{cite.title || 'Web Source'}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Interim live speech transcript */}
          {interimTranscript && (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex justify-end"
            >
              <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-cyan-950/40 border border-cyan-500/30 px-3.5 py-2 text-cyan-200 text-sm italic flex items-center gap-2">
                <Mic className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>&ldquo;{interimTranscript}&rdquo;</span>
              </div>
            </motion.div>
          )}

          {/* Listening indicator bar */}
          {state === 'LISTENING' && !interimTranscript && (
            <div className="flex items-center gap-2 text-cyan-300 text-xs py-2 px-3 bg-cyan-950/30 border border-cyan-500/25 rounded-xl">
              <Mic className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>Listening — ask Modi anything in any language.</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Interactive Contextual Follow-Up Suggestions */}
        {activeFollowUps.length > 0 && state !== 'PROCESSING' && (
          <div className="mt-3 pt-3 border-t border-slate-800/70">
            <div className="text-[11px] font-mono text-slate-400 mb-2 flex items-center gap-1.5">
              <CornerDownRight className="w-3 h-3 text-cyan-400" />
              <span>{hasUserAsked ? 'Ask next' : 'Try asking Modi'}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeFollowUps.map((prompt, pIdx) => (
                <button
                  key={pIdx}
                  type="button"
                  onClick={() => onSendMessage(prompt)}
                  className="px-3 py-1.5 rounded-lg bg-[#12213D] hover:bg-[#192E54] border border-[#1E3356] hover:border-cyan-400/60 text-slate-200 hover:text-cyan-200 text-xs font-medium transition cursor-pointer text-left"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Paused Mid-Explanation Resume Banner */}
      {pausedTopic && state !== 'SPEAKING' && state !== 'PROCESSING' && (
        <div className="w-full mb-2.5 px-3.5 py-2.5 rounded-xl bg-[#0E1E38] border border-cyan-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="text-slate-200 leading-snug">
            <span className="text-cyan-300 font-semibold">Paused mid-answer</span>
            <span className="text-slate-400">
              {' '}
              &mdash; ask your quick question now, and Modi will clarify it and pick right back up afterward.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onResumeTopic && (
              <button
                type="button"
                onClick={onResumeTopic}
                className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 font-medium flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Continue</span>
              </button>
            )}
            {onDismissPausedTopic && (
              <button
                type="button"
                onClick={onDismissPausedTopic}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition cursor-pointer"
                title="Dismiss paused topic"
                aria-label="Dismiss paused topic"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Hybrid Text, Voice & Attachment Input Bar */}
      <form onSubmit={handleSubmit} className="w-full flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenUpload}
          className="p-3 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-slate-400 hover:text-cyan-300 border border-slate-800 transition cursor-pointer shrink-0"
          title="Attach image or document"
        >
          <Paperclip className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          className={`p-3 rounded-xl border transition cursor-pointer shrink-0 ${
            state === 'LISTENING'
              ? 'bg-cyan-500/25 text-cyan-300 border-cyan-400 shadow-[0_0_15px_rgba(56,189,248,0.3)]'
              : isMuted
                ? 'bg-rose-500/20 text-rose-400 border-rose-500/40'
                : 'bg-slate-900/90 hover:bg-slate-800 text-cyan-400 border-slate-800'
          }`}
          title={state === 'LISTENING' ? 'Listening (Click to stop)' : 'Click to talk'}
        >
          {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <div className="flex-1 relative">
          <input
            id="aura-chat-input"
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              state === 'LISTENING'
                ? 'Listening... or type your question here'
                : 'Ask Modi anything or tap mic to talk...'
            }
            className="w-full bg-slate-900/90 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/50 transition font-sans"
          />
        </div>

        <button
          type="submit"
          disabled={!inputText.trim()}
          className="p-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90 transition shadow-lg shadow-cyan-500/20 cursor-pointer shrink-0"
          title="Send question"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
