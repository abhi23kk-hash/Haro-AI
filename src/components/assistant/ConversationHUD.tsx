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
  FileText,
  Loader2,
  AlertCircle,
  Camera,
  CameraOff,
  Monitor,
  MonitorOff,
  GraduationCap,
  ClipboardList,
} from 'lucide-react';
import { ChatMessage, AssistantState, InterruptedSpeechContext, ExamSetupConfig, SavedExamTest } from '../../types';
import { VisualResponseCard } from './VisualResponseCard';
import { MathRenderer } from './MathRenderer';
import { LiveVisionPreviewBar } from './LiveVisionPreviewBar';
import { SourceSummaryCard } from './SourceSummaryCard';
import type { ActiveVisionSession } from '../../utils/liveVisionCapture';
import {
  prepareUploadedFile,
  extractFilesFromClipboard,
  type PreparedAttachment,
} from '../../utils/fileAttachmentHelper';

interface ConversationHUDProps {
  messages: ChatMessage[];
  state: AssistantState;
  interimTranscript: string;
  audioLevel?: number;
  isNoiseFilterActive?: boolean;
  onToggleNoiseFilter?: () => void;
  onSendMessage: (text: string) => void;
  onSendAttachment?: (attachment: PreparedAttachment, userPrompt: string) => void;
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
  activeVisionSession?: ActiveVisionSession | null;
  visionError?: string | null;
  visionVideoRef?: React.RefObject<HTMLVideoElement | null>;
  isLiveVoiceConnected?: boolean;
  onToggleCamera?: () => void;
  onToggleScreenShare?: () => void;
  onStopVision?: () => void;
  onDismissVisionError?: () => void;
  onEditImage?: (
    instruction: string,
    source: { imageUrl: string; prompt?: string; title?: string }
  ) => void;
  onRefineDiagram?: (
    instruction: string,
    diagram: { diagramCode: string; title?: string }
  ) => void;
  onSubmitClarification?: (resolvedQuery: string, isCustomInput?: boolean) => void;
  onExamTestGenerated?: (test: SavedExamTest, introText: string, messageId?: string) => void;
  onSavedTestsChanged?: () => void;
  onOpenSavedTest?: (test: SavedExamTest) => void;
  onOpenTestStudioLibrary?: () => void;
  savedTestsCount?: number;
  onOpenExamStudio?: (
    view: 'setup' | 'test',
    payload: { setup?: ExamSetupConfig; test?: SavedExamTest; title?: string; messageId?: string }
  ) => void;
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
  onSendAttachment,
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
  activeVisionSession = null,
  visionError = null,
  visionVideoRef,
  isLiveVoiceConnected = false,
  onToggleCamera,
  onToggleScreenShare,
  onStopVision,
  onDismissVisionError,
  onEditImage,
  onRefineDiagram,
  onSubmitClarification,
  onExamTestGenerated,
  onSavedTestsChanged,
  onOpenSavedTest,
  onOpenTestStudioLibrary,
  savedTestsCount = 0,
  onOpenExamStudio,
}) => {
  const [inputText, setInputText] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<PreparedAttachment | null>(null);
  const [attachmentPreparing, setAttachmentPreparing] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDraggingOverChat, setIsDraggingOverChat] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollContentRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const lastArtifactSignatureRef = useRef('');
  const lastMessageCountRef = useRef(messages.length);

  const scrollToLatestContent = (behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior });
    }
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior, block: 'nearest' });
    }
  };

  useEffect(() => {
    const lastMsg = messages[messages.length - 1];
    const artifactSig = lastMsg
      ? [
          lastMsg.id,
          lastMsg.visualContent?.type || '',
          lastMsg.visualContent?.status || '',
          lastMsg.visualContent?.url || '',
          lastMsg.visualContent?.imageUrl ? 'img' : '',
          lastMsg.sourcesSummary?.length || 0,
          lastMsg.citations?.length || 0,
          lastMsg.isStreaming ? 'stream' : 'done',
        ].join('|')
      : '';

    const hasNewMessage = messages.length !== lastMessageCountRef.current;
    const hasNewArtifact = artifactSig !== lastArtifactSignatureRef.current;
    lastMessageCountRef.current = messages.length;
    lastArtifactSignatureRef.current = artifactSig;

    if (hasNewMessage || hasNewArtifact || state === 'PROCESSING') {
      isNearBottomRef.current = true;
    }

    if (isNearBottomRef.current) {
      const raf1 = requestAnimationFrame(() => {
        scrollToLatestContent(hasNewArtifact || hasNewMessage ? 'smooth' : 'auto');
      });
      const timer = window.setTimeout(() => {
        if (isNearBottomRef.current) {
          scrollToLatestContent('smooth');
        }
      }, 140);
      return () => {
        cancelAnimationFrame(raf1);
        clearTimeout(timer);
      };
    }
  }, [messages, interimTranscript, state]);

  useEffect(() => {
    const contentEl = scrollContentRef.current;
    if (!contentEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (isNearBottomRef.current) {
        scrollToLatestContent('smooth');
      }
    });
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, []);

  const attachLocalFile = async (file: File) => {
    setAttachmentError(null);
    setAttachmentPreparing(true);
    try {
      const prepared = await prepareUploadedFile(file);
      setPendingAttachment(prepared);
    } catch (err: any) {
      setAttachmentError(err?.message || 'Could not attach that file.');
    } finally {
      setAttachmentPreparing(false);
    }
  };

  const handleChatDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer?.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOverChat(false);
    void attachLocalFile(e.dataTransfer.files[0]);
  };

  const handleChatDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingOverChat) setIsDraggingOverChat(true);
  };

  const handleChatDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDraggingOverChat(false);
  };

  const handleInputPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const files = extractFilesFromClipboard(e.clipboardData);
    if (files.length > 0) {
      e.preventDefault();
      void attachLocalFile(files[0]);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (attachmentPreparing) return;
    if (pendingAttachment && onSendAttachment) {
      const promptToSend =
        inputText.trim() ||
        (pendingAttachment.isImage
          ? 'What is in this image or screenshot? Read and explain clearly.'
          : `Read and summarize "${pendingAttachment.name}".`);
      onSendAttachment(pendingAttachment, promptToSend);
      setPendingAttachment(null);
      setAttachmentError(null);
      setInputText('');
      return;
    }
    if (!inputText.trim()) return;
    onSendMessage(inputText.trim());
    setInputText('');
  };

  const latestAssistantMessage = messages.filter((m) => m.role === 'assistant').slice(-1)[0];
  const hasUserAsked = messages.some((m) => m.role === 'user');
  const activeFollowUps =
    !latestAssistantMessage?.isStreaming &&
    latestAssistantMessage?.visualContent?.type !== 'clarification' &&
    latestAssistantMessage?.followUps?.length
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

      {/* Main Interactive Conversation Panel (supports direct drag & drop of any file/screenshot) */}
      <div
        onDrop={handleChatDrop}
        onDragOver={handleChatDragOver}
        onDragLeave={handleChatDragLeave}
        className={`w-full bg-[#0D182E] border rounded-2xl p-4 sm:p-5 mb-3 shadow-xl flex flex-col transition relative ${
          isDraggingOverChat ? 'border-cyan-400 ring-2 ring-cyan-500/30' : 'border-[#1E3356]'
        }`}
      >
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

            {onOpenTestStudioLibrary && (
              <button
                type="button"
                onClick={onOpenTestStudioLibrary}
                className="px-2.5 py-1 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700 text-[11px] font-medium flex items-center gap-1 hover:bg-slate-700 hover:text-cyan-200 transition whitespace-nowrap shrink-0 cursor-pointer"
                title="Open Exam & Interview Test Studio"
              >
                <ClipboardList className="w-3 h-3 text-cyan-400" />
                <span>Tests{savedTestsCount > 0 ? ` (${savedTestsCount})` : ''}</span>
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
          onScroll={(e) => {
            const el = e.currentTarget;
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            isNearBottomRef.current = distanceFromBottom < 120;
          }}
          onLoadCapture={() => {
            if (isNearBottomRef.current) {
              requestAnimationFrame(() => scrollToLatestContent('smooth'));
            }
          }}
          className="max-h-[54vh] min-h-[240px] overflow-y-auto pr-1 scroll-smooth"
        >
          <div ref={scrollContentRef} className="space-y-4">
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
                    {m.attachment && (
                      <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/75 border border-cyan-500/30 text-xs text-cyan-100">
                        <FileText className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                        <span className="font-medium truncate max-w-[220px]">{m.attachment.name}</span>
                        {m.attachment.sizeLabel && (
                          <span className="text-[10px] text-slate-400 font-mono shrink-0">
                            ({m.attachment.sizeLabel})
                          </span>
                        )}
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
                      {!m.isStreaming &&
                        m.id !== 'greeting_msg' &&
                        m.text.trim().length > 45 &&
                        m.visualContent?.type !== 'quiz' && (
                          <button
                            type="button"
                            onClick={() =>
                              onSendMessage(
                                `Quiz me on ${m.visualContent?.title || m.text.slice(0, 70)}`
                              )
                            }
                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/70 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-cyan-200 text-[11px] font-medium transition cursor-pointer whitespace-nowrap shrink-0"
                            title="Launch an interactive quiz & flashcards on this topic"
                          >
                            <GraduationCap className="w-3.5 h-3.5 text-cyan-400" />
                            <span className="hidden sm:inline">Quiz Me</span>
                          </button>
                        )}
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

                  {/* Visual Companion (Math card, Code, Tables, Links, Generated Images, Quiz, Sources) */}
                  {m.visualContent && (
                    <div className="pt-1">
                      <VisualResponseCard
                        content={m.visualContent}
                        onRetryImage={(p) => onSendMessage(`Generate an image of ${p}`)}
                        onEditImage={onEditImage}
                        onRefineDiagram={onRefineDiagram}
                        onSpeakText={(txt) => onSpeakMessage?.(txt, undefined, m.language)}
                        onRequestCustomSimulation={(promptText) => onSendMessage(promptText)}
                        onSubmitClarification={onSubmitClarification}
                        onExamTestGenerated={(test, introText) =>
                          onExamTestGenerated?.(test, introText, m.id)
                        }
                        onSavedTestsChanged={onSavedTestsChanged}
                        onOpenSavedTest={onOpenSavedTest}
                        onOpenExamStudio={
                          onOpenExamStudio
                            ? (view, payload) =>
                                onOpenExamStudio(view, { ...payload, messageId: m.id })
                            : undefined
                        }
                      />
                    </div>
                  )}

                  {/* Clickable Web Search & YouTube Source Cards */}
                  {m.sourcesSummary &&
                    m.sourcesSummary.length > 0 &&
                    m.visualContent?.type !== 'sources' &&
                    m.visualContent?.type !== 'weather' &&
                    m.visualContent?.type !== 'cricket' &&
                    m.visualContent?.type !== 'market' && (
                      <div className="pt-1">
                        <SourceSummaryCard
                          sources={m.sourcesSummary}
                          onFollowUp={(promptText) => onSendMessage(promptText)}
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

      {/* Pending Attachment Preview or Error Bar */}
      {(attachmentPreparing || attachmentError || pendingAttachment) && (
        <div className="w-full mb-2">
          {attachmentError && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="truncate">{attachmentError}</span>
              </div>
              <button
                type="button"
                onClick={() => setAttachmentError(null)}
                className="text-rose-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {attachmentPreparing && (
            <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-cyan-500/30 text-cyan-200 text-xs flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
              <span>Preparing attached file...</span>
            </div>
          )}

          {pendingAttachment && !attachmentPreparing && (
            <div className="px-3 py-2 rounded-xl bg-[#0E1E38] border border-cyan-500/40 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {pendingAttachment.isImage ? (
                  <img
                    src={pendingAttachment.previewUrl}
                    alt={pendingAttachment.name}
                    className="w-10 h-10 rounded-lg object-cover border border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-slate-800 text-cyan-300 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-100 truncate">{pendingAttachment.name}</p>
                  <p className="text-[11px] text-slate-400 font-mono truncate">
                    {pendingAttachment.sizeLabel} &middot; Type your question and press Send
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingAttachment(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
                title="Remove attachment"
                aria-label="Remove attachment"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Live Camera / Screen-Share Vision Bar */}
      {visionVideoRef && onStopVision && onDismissVisionError && (
        <LiveVisionPreviewBar
          visionSession={activeVisionSession}
          visionError={visionError}
          isLiveVoiceConnected={isLiveVoiceConnected}
          videoElementRef={visionVideoRef}
          onAskAboutView={(prompt) => onSendMessage(prompt)}
          onStopVision={onStopVision}
          onDismissError={onDismissVisionError}
        />
      )}

      {/* Hybrid Text, Voice, Camera, Screen & Attachment Input Bar */}
      <form onSubmit={handleSubmit} className="w-full flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onOpenUpload}
          className="p-3 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-slate-400 hover:text-cyan-300 border border-slate-800 transition cursor-pointer shrink-0"
          title="Attach image, screenshot, PDF, Office doc, or code file"
          aria-label="Attach file"
        >
          <Paperclip className="w-4 h-4" />
        </button>

        {onToggleCamera && (
          <button
            type="button"
            onClick={onToggleCamera}
            className={`p-3 rounded-xl border transition cursor-pointer shrink-0 ${
              activeVisionSession?.kind === 'camera'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/70'
                : 'bg-slate-900/90 hover:bg-slate-800 text-slate-400 hover:text-cyan-300 border-slate-800'
            }`}
            title={
              activeVisionSession?.kind === 'camera'
                ? 'Stop live camera vision'
                : 'Share live camera with Modi'
            }
            aria-label={
              activeVisionSession?.kind === 'camera'
                ? 'Stop live camera vision'
                : 'Share live camera with Modi'
            }
          >
            {activeVisionSession?.kind === 'camera' ? (
              <CameraOff className="w-4 h-4" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
          </button>
        )}

        {onToggleScreenShare && (
          <button
            type="button"
            onClick={onToggleScreenShare}
            className={`p-3 rounded-xl border transition cursor-pointer shrink-0 ${
              activeVisionSession?.kind === 'screen'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/70'
                : 'bg-slate-900/90 hover:bg-slate-800 text-slate-400 hover:text-cyan-300 border-slate-800'
            }`}
            title={
              activeVisionSession?.kind === 'screen'
                ? 'Stop screen sharing'
                : 'Share browser tab or window with Modi'
            }
            aria-label={
              activeVisionSession?.kind === 'screen'
                ? 'Stop screen sharing'
                : 'Share browser tab or window with Modi'
            }
          >
            {activeVisionSession?.kind === 'screen' ? (
              <MonitorOff className="w-4 h-4" />
            ) : (
              <Monitor className="w-4 h-4" />
            )}
          </button>
        )}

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
            onPaste={handleInputPaste}
            placeholder={
              pendingAttachment
                ? `Ask a question about ${pendingAttachment.name}...`
                : state === 'LISTENING'
                  ? 'Listening... or type / paste screenshot (Ctrl+V)'
                  : 'Ask Modi anything, drop a file, or paste a screenshot (Ctrl+V)...'
            }
            className="w-full bg-slate-900/90 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/50 transition font-sans"
          />
        </div>

        <button
          type="submit"
          disabled={(!inputText.trim() && !pendingAttachment) || attachmentPreparing}
          className="p-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90 transition shadow-lg shadow-cyan-500/20 cursor-pointer shrink-0"
          title="Send question"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
