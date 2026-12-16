import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bookmark,
  Check,
  ClipboardList,
  Clock,
  Code2,
  Download,
  FileText,
  GitBranch,
  History,
  Image as ImageIcon,
  MessageSquarePlus,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Sigma,
  Trash2,
  X,
} from 'lucide-react';
import type { ConversationSession, SavedExamTest, VoiceNote } from '../../types';

interface SessionHistorySidebarProps {
  isOpen: boolean;
  initialTab?: 'sessions' | 'notes' | 'tests';
  onClose: () => void;
  sessions: ConversationSession[];
  activeSessionId: string;
  onSelectSession: (session: ConversationSession) => void;
  onNewSession: () => void;
  onDeleteSession: (sessionId: string) => void;
  onExportSessionMarkdown: (session: ConversationSession) => void;
  onExportSessionPdf: (session: ConversationSession) => void;
  notes: VoiceNote[];
  onCreateNote: (title: string, content: string, tags: string[]) => Promise<void> | void;
  onDeleteNote: (noteId: string) => void;
  onExportNotesMarkdown: (notes: VoiceNote[], title?: string) => void;
  onExportNotesPdf: (notes: VoiceNote[], title?: string) => void;
  savedTests?: SavedExamTest[];
  onOpenSavedTest?: (test: SavedExamTest) => void;
  onDeleteSavedTest?: (testId: string) => void;
  onOpenFeaturesReport?: () => void;
}

export const SessionHistorySidebar: React.FC<SessionHistorySidebarProps> = ({
  isOpen,
  initialTab = 'sessions',
  onClose,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onExportSessionMarkdown,
  onExportSessionPdf,
  notes,
  onCreateNote,
  onDeleteNote,
  onExportNotesMarkdown,
  onExportNotesPdf,
  savedTests = [],
  onOpenSavedTest,
  onDeleteSavedTest,
  onOpenFeaturesReport,
}) => {
  const [activeTab, setActiveTab] = useState<'sessions' | 'notes' | 'tests'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewNoteForm, setShowNewNoteForm] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteTags, setNoteTags] = useState('Study, Modi');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.messages.some((m) => m.text?.toLowerCase().includes(q))
    );
  }, [sessions, searchQuery]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }, [notes, searchQuery]);

  const filteredTests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedTests;
    return savedTests.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.topic.toLowerCase().includes(q) ||
        t.examFocus.toLowerCase().includes(q)
    );
  }, [savedTests, searchQuery]);

  if (!isOpen) return null;

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    await onCreateNote(
      noteTitle.trim() || 'Study Note',
      noteContent.trim(),
      noteTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    );
    setNoteTitle('');
    setNoteContent('');
    setShowNewNoteForm(false);
  };

  const getArtifactCounts = (session: ConversationSession) => {
    let diagrams = 0;
    let code = 0;
    let math = 0;
    let images = 0;
    let visualizers = 0;
    for (const m of session.messages) {
      const t = m.visualContent?.type;
      if (t === 'diagram') diagrams++;
      else if (t === 'code') code++;
      else if (t === 'math') math++;
      else if (t === 'image') images++;
      else if (t === 'visualizer') visualizers++;
    }
    return { diagrams, code, math, images, visualizers };
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-slate-950/65 backdrop-blur-xs animate-fadeIn print:hidden"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Conversation History and Saved Study Notes"
    >
      <aside
        className="w-full max-w-[390px] h-full bg-[#091326] border-r border-[#1E3356] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Header */}
        <div className="px-4 py-3.5 border-b border-[#1E3356] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Library &amp; Study Notes
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenFeaturesReport && (
              <button
                type="button"
                onClick={onOpenFeaturesReport}
                className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-cyan-500/35 text-cyan-200 text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer"
                title="Open complete App Features Report & PDF"
              >
                <FileText className="w-3 h-3 text-cyan-400" />
                <span>App Report</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition cursor-pointer"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-4 pt-3 pb-2 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('sessions')}
            className={`px-2 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border transition cursor-pointer whitespace-nowrap ${
              activeTab === 'sessions'
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                : 'bg-[#0E1B33] border-[#1E3356] text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span className="tabular-nums">Chats ({sessions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tests')}
            className={`px-2 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border transition cursor-pointer whitespace-nowrap ${
              activeTab === 'tests'
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                : 'bg-[#0E1B33] border-[#1E3356] text-slate-400 hover:text-slate-200'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span className="tabular-nums">Tests ({savedTests.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('notes')}
            className={`px-2 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border transition cursor-pointer whitespace-nowrap ${
              activeTab === 'notes'
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                : 'bg-[#0E1B33] border-[#1E3356] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0" />
            <span className="tabular-nums">Notes ({notes.length})</span>
          </button>
        </div>

        {/* Search Input */}
        <div className="px-4 pb-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'sessions'
                  ? 'Search past chats & topics...'
                  : activeTab === 'tests'
                    ? 'Search saved tests, VTU, GATE...'
                    : 'Search saved notes & tags...'
              }
              className="w-full bg-[#0E1B33] border border-[#1E3356] rounded-xl pl-8 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60"
            />
          </div>
        </div>

        {/* Action Toolbar */}
        {activeTab === 'sessions' ? (
          <div className="px-4 pb-3 flex items-center gap-2 border-b border-slate-800/70">
            <button
              type="button"
              onClick={() => {
                onNewSession();
                onClose();
              }}
              className="flex-1 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>New Chat Session</span>
            </button>
          </div>
        ) : activeTab === 'tests' ? (
          <div className="px-4 pb-3 flex items-center justify-between gap-2 border-b border-slate-800/70 text-[11px] text-slate-400">
            <span>Retry any saved test or open from chat</span>
          </div>
        ) : (
          <div className="px-4 pb-3 flex items-center gap-2 border-b border-slate-800/70">
            <button
              type="button"
              onClick={() => setShowNewNoteForm((v) => !v)}
              className="flex-1 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showNewNoteForm ? 'Cancel' : 'New Study Note'}</span>
            </button>
            {notes.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => onExportNotesMarkdown(filteredNotes, 'Modi Saved Study Notes')}
                  title="Export all visible notes as Markdown"
                  className="px-2.5 py-2 rounded-xl bg-[#0E1B33] hover:bg-slate-800 border border-[#1E3356] text-slate-200 text-xs font-medium flex items-center gap-1 transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  <span>.md</span>
                </button>
                <button
                  type="button"
                  onClick={() => onExportNotesPdf(filteredNotes, 'Modi Saved Study Notes')}
                  title="Export all visible notes as PDF"
                  className="px-2.5 py-2 rounded-xl bg-[#0E1B33] hover:bg-slate-800 border border-[#1E3356] text-slate-200 text-xs font-medium flex items-center gap-1 transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-cyan-400" />
                  <span>PDF</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* Scrollable Content List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {activeTab === 'tests' ? (
            filteredTests.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-500 space-y-1.5">
                <ClipboardList className="w-6 h-6 mx-auto text-slate-600" />
                <p>No saved tests yet.</p>
                <p className="text-[11px] text-slate-600">
                  Ask Modi to prepare a test on any topic (e.g., &ldquo;Prepare a VTU test on Operating Systems&rdquo;) to save it here for unlimited retries.
                </p>
              </div>
            ) : (
              filteredTests.map((t) => {
                const maxMarks = t.questions.reduce((s, q) => s + (q.metadata?.marks || 5), 0);
                const latestAttempt = t.attempts?.[0];
                const bestScore =
                  t.attempts && t.attempts.length > 0
                    ? Math.max(...t.attempts.map((a) => a.scoreAwarded))
                    : null;
                return (
                  <div
                    key={t.id}
                    className="rounded-xl border border-[#1E3356] bg-[#0E1B33]/85 p-3 space-y-2.5 hover:border-cyan-500/40 transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {t.title}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                          {t.examFocus} · {t.questions.length} Qs · {maxMarks} Marks
                        </div>
                      </div>
                      {onDeleteSavedTest && (
                        <button
                          type="button"
                          onClick={() => onDeleteSavedTest(t.id)}
                          title="Delete saved test"
                          className="p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-slate-800/80 transition cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between gap-2">
                      <div className="text-[10px] font-mono tabular-nums text-slate-400">
                        {t.attempts?.length > 0 ? (
                          <span>
                            {t.attempts.length} attempt{t.attempts.length === 1 ? '' : 's'} · Best{' '}
                            <strong className="text-cyan-300">
                              {bestScore}/{latestAttempt?.totalMarks || maxMarks}
                            </strong>
                          </span>
                        ) : (
                          <span>Not attempted yet</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenSavedTest?.(t);
                          onClose();
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                      >
                        {t.attempts?.length > 0 ? (
                          <>
                            <RotateCcw className="w-3 h-3" />
                            <span>Retry Test</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" />
                            <span>Start Test</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : activeTab === 'sessions' ? (
            filteredSessions.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-500">
                No saved conversations yet. Start chatting and your sessions, diagrams, code, and math solutions will be saved automatically.
              </div>
            ) : (
              filteredSessions.map((session) => {
                const isActive = session.id === activeSessionId;
                const counts = getArtifactCounts(session);
                const msgCount = session.messages.filter((m) => m.id !== 'greeting_msg').length;
                return (
                  <div
                    key={session.id}
                    className={`rounded-xl border p-3 transition ${
                      isActive
                        ? 'bg-cyan-950/35 border-cyan-400/60 shadow-sm'
                        : 'bg-[#0E1B33]/85 border-[#1E3356] hover:border-cyan-500/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSession(session);
                          onClose();
                        }}
                        className="flex-1 text-left cursor-pointer min-w-0"
                      >
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {session.title || 'Conversation'}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-1 font-mono">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5" />
                            {new Date(session.updatedAt).toLocaleDateString([], {
                              month: 'short',
                              day: 'numeric',
                            })}{' '}
                            {new Date(session.updatedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <span>&middot; {msgCount || session.messages.length} msgs</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteSession(session.id)}
                        title="Delete saved session"
                        className="p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-slate-800/80 transition cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Artifact Summary + Direct Export Actions */}
                    <div className="mt-2 pt-2 border-t border-slate-800/70 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-mono text-slate-300">
                        {counts.diagrams > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 text-cyan-300 inline-flex items-center gap-1">
                            <GitBranch className="w-2.5 h-2.5" />
                            {counts.diagrams}
                          </span>
                        )}
                        {counts.code > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-950/60 border border-indigo-500/30 text-indigo-300 inline-flex items-center gap-1">
                            <Code2 className="w-2.5 h-2.5" />
                            {counts.code}
                          </span>
                        )}
                        {counts.math > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 inline-flex items-center gap-1">
                            <Sigma className="w-2.5 h-2.5" />
                            {counts.math}
                          </span>
                        )}
                        {counts.images > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-500/30 text-amber-300 inline-flex items-center gap-1">
                            <ImageIcon className="w-2.5 h-2.5" />
                            {counts.images}
                          </span>
                        )}
                        {counts.visualizers > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-950/60 border border-sky-500/30 text-sky-300 inline-flex items-center gap-1">
                            <Activity className="w-2.5 h-2.5" />
                            {counts.visualizers}
                          </span>
                        )}
                        {counts.diagrams + counts.code + counts.math + counts.images + counts.visualizers === 0 && (
                          <span className="text-slate-500">Text chat</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onExportSessionMarkdown(session)}
                          title="Export session to Markdown"
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-medium inline-flex items-center gap-1 transition cursor-pointer"
                        >
                          <Download className="w-2.5 h-2.5 text-cyan-400" />
                          <span>MD</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onExportSessionPdf(session)}
                          title="Export session to PDF"
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-medium inline-flex items-center gap-1 transition cursor-pointer"
                        >
                          <Printer className="w-2.5 h-2.5 text-cyan-400" />
                          <span>PDF</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )
          ) : (
            <>
              {showNewNoteForm && (
                <form
                  onSubmit={handleSaveNote}
                  className="rounded-xl border border-cyan-500/40 bg-[#0E1B33] p-3 space-y-2.5 mb-3"
                >
                  <input
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note title (e.g. L={ww} Turing Machine)"
                    className="w-full bg-[#091326] border border-[#1E3356] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500"
                  />
                  <textarea
                    rows={3}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Write study note summary..."
                    className="w-full bg-[#091326] border border-[#1E3356] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500"
                  />
                  <input
                    type="text"
                    value={noteTags}
                    onChange={(e) => setNoteTags(e.target.value)}
                    placeholder="Tags (comma-separated)"
                    className="w-full bg-[#091326] border border-[#1E3356] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={!noteContent.trim()}
                    className="w-full py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 text-xs font-semibold transition cursor-pointer"
                  >
                    Save Study Note
                  </button>
                </form>
              )}

              {filteredNotes.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-500 space-y-1.5">
                  <FileText className="w-6 h-6 mx-auto text-slate-600" />
                  <p>No saved study notes yet.</p>
                  <p className="text-[11px] text-slate-600">
                    Click &ldquo;Save Note&rdquo; on any Modi answer to bookmark diagrams, code, or math steps here.
                  </p>
                </div>
              ) : (
                filteredNotes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-xl border border-[#1E3356] bg-[#0E1B33]/85 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {note.title}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          {new Date(note.createdAt).toLocaleDateString()}
                          {note.visualContent?.type ? ` · ${note.visualContent.type.toUpperCase()}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteNote(note.id)}
                        title="Delete note"
                        className="p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-slate-800/80 transition cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed line-clamp-4 whitespace-pre-wrap">
                      {note.content}
                    </p>

                    <div className="pt-1.5 border-t border-slate-800/70 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex flex-wrap gap-1">
                        {(note.tags || []).slice(0, 3).map((tag, i) => (
                          <span
                            key={i}
                            className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onExportNotesMarkdown([note], note.title);
                            setCopiedId(note.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-medium inline-flex items-center gap-1 transition cursor-pointer"
                          title="Export note as Markdown"
                        >
                          {copiedId === note.id ? (
                            <Check className="w-2.5 h-2.5 text-emerald-400" />
                          ) : (
                            <Download className="w-2.5 h-2.5 text-cyan-400" />
                          )}
                          <span>MD</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onExportNotesPdf([note], note.title)}
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-medium inline-flex items-center gap-1 transition cursor-pointer"
                          title="Export note as PDF"
                        >
                          <Printer className="w-2.5 h-2.5 text-cyan-400" />
                          <span>PDF</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
