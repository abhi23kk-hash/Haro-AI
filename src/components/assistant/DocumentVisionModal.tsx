import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  UploadCloud,
  FileText,
  Sparkles,
  Eye,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  prepareUploadedFile,
  extractFilesFromClipboard,
  type PreparedAttachment,
} from '../../utils/fileAttachmentHelper';

interface DocumentVisionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitFile: (fileData: PreparedAttachment, userPrompt: string) => void;
}

export const DocumentVisionModal: React.FC<DocumentVisionModalProps> = ({
  isOpen,
  onClose,
  onSubmitFile,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<PreparedAttachment | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFile = useCallback(async (file: File) => {
    setErrorMessage(null);
    setIsPreparing(true);
    try {
      const prepared = await prepareUploadedFile(file);
      setSelectedFile(prepared);
      if (prepared.isImage) {
        setPrompt('What is in this screenshot/image? Read and explain everything clearly.');
      } else {
        setPrompt('Read this file and summarize the key points or answer my question.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not load that file. Please try another file.');
    } finally {
      setIsPreparing(false);
    }
  }, []);

  const handleFiles = useCallback(
    (fileList: FileList | File[] | null) => {
      if (!fileList || fileList.length === 0) return;
      void processFile(fileList[0]);
    },
    [processFile]
  );

  // Support Ctrl+V / Cmd+V screenshot or file paste right inside the modal
  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const pastedFiles = extractFilesFromClipboard(e.clipboardData);
      if (pastedFiles.length > 0) {
        e.preventDefault();
        handleFiles(pastedFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isOpen, handleFiles]);

  if (!isOpen) return null;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || isPreparing) return;
    onSubmitFile(
      selectedFile,
      prompt.trim() ||
        (selectedFile.isImage
          ? 'Explain what is in this image or screenshot.'
          : `Read and summarize "${selectedFile.name}".`)
    );
    setSelectedFile(null);
    setErrorMessage(null);
    onClose();
  };

  const handleResetAndClose = () => {
    setErrorMessage(null);
    onClose();
  };

  const presetQueries = selectedFile?.isImage
    ? [
        'What is in this screenshot?',
        'Read all text and errors shown.',
        'Explain this diagram step by step.',
        'Solve this problem step by step.',
      ]
    : [
        'Summarize the key points.',
        'Explain this file simply.',
        'Find important facts or bugs.',
        'Quiz me on this document.',
      ];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="glass-panel-glow rounded-3xl p-6 max-w-xl w-full space-y-5 border border-slate-700 shadow-2xl relative">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center">
              <Eye className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Attach Image, Screenshot, or File</h3>
              <p className="text-xs text-slate-400">
                Drop, browse, or press Ctrl+V to paste any screenshot, PDF, Office doc, or code file
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMessage && (
          <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Dropzone */}
        {!selectedFile ? (
          <div
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={() => !isPreparing && fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition flex flex-col items-center justify-center gap-3 ${
              dragActive
                ? 'border-cyan-400 bg-cyan-500/10'
                : 'border-slate-700 hover:border-slate-500 bg-slate-900/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center">
              {isPreparing ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : (
                <UploadCloud className="w-6 h-6" />
              )}
            </div>
            <div>
              <p className="text-sm font-medium text-slate-200">
                {isPreparing
                  ? 'Preparing file...'
                  : 'Drag & drop, click to browse, or Ctrl+V paste'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                PNG, JPG, WebP screenshots, PDF, DOCX, XLSX, PPTX, TXT, CSV, JSON & code (up to 18 MB)
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSend} className="space-y-4">
            {/* File Preview */}
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex items-center gap-4">
              {selectedFile.isImage ? (
                <img
                  src={selectedFile.previewUrl}
                  alt="Upload preview"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 object-cover rounded-xl border border-slate-700"
                />
              ) : (
                <div className="w-20 h-20 rounded-xl bg-slate-800 flex items-center justify-center text-cyan-400">
                  <FileText className="w-8 h-8" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-100 truncate">{selectedFile.name}</p>
                <p className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                  {selectedFile.sizeLabel} &middot; {selectedFile.mimeType}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setErrorMessage(null);
                  }}
                  className="text-xs text-rose-400 hover:underline mt-2 inline-block cursor-pointer"
                >
                  Change file
                </button>
              </div>
            </div>

            {/* Quick Action Suggestion Chips */}
            <div>
              <span className="text-xs text-slate-400 block mb-2 font-mono">QUICK QUESTIONS:</span>
              <div className="flex flex-wrap gap-2">
                {presetQueries.map((q, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPrompt(q)}
                    className={`text-xs px-3 py-1.5 rounded-lg border transition cursor-pointer ${
                      prompt === q
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Prompt Input */}
            <div>
              <label className="text-xs text-slate-400 block mb-1">
                What would you like to ask about this?
              </label>
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask any question about this screenshot or file..."
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-cyan-500/60"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleResetAndClose}
                className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPreparing}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:opacity-95 text-white font-medium text-xs shadow-lg shadow-cyan-500/20 flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Ask Modi</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
