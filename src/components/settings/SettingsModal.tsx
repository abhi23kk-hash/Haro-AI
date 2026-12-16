import React, { useState } from 'react';
import { X, Settings as SettingsIcon, Volume2, Mic, Info, FileDown, FileText, Loader2 } from 'lucide-react';
import { UserSettings } from '../../types.ts';
import { downloadOrShareFeaturesPdf } from './FeaturesReportModal.tsx';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UserSettings;
  onUpdateSettings: (newSettings: Partial<UserSettings>) => void;
  isDemoMode: boolean;
  onOpenFeaturesReport?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  isDemoMode,
  onOpenFeaturesReport,
}) => {
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleDirectDownload = async () => {
    setDownloadingPdf(true);
    setPdfNotice(null);
    const res = await downloadOrShareFeaturesPdf();
    setDownloadingPdf(false);
    if (!res.ok) {
      setPdfNotice('Could not download directly here. Tap "Open Report" to read, print, or share the PDF.');
    } else if (res.message) {
      setPdfNotice(res.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="glass-panel-glow rounded-2xl p-6 max-w-xl w-full max-h-[90vh] overflow-y-auto space-y-6 border border-slate-700 shadow-2xl relative">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center">
              <SettingsIcon className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Assistant &amp; Voice Settings</h3>
              <p className="text-xs text-slate-400">
                Configure Gemini voice engine and interruption sensitivity
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isDemoMode && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-200">
            <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <span className="font-semibold text-amber-300">Offline/Local Mode Active:</span>
              <p className="text-slate-300 mt-0.5">
                Operating using local conversational heuristics with fast instant responses.
              </p>
            </div>
          </div>
        )}

        <div className="space-y-5">
          {/* Voice & Acoustic Engine */}
          <div className="space-y-3">
            <h4 className="text-xs font-mono text-cyan-400 flex items-center gap-1.5 uppercase">
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Voice &amp; Acoustic Engine</span>
            </h4>

            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 space-y-4">
              <div>
                <label className="text-xs text-slate-300 font-medium block mb-1.5">
                  Audio Speech Engine
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ttsEngine: 'gemini' })}
                    className={`p-3 rounded-xl border text-left text-xs transition cursor-pointer ${
                      settings.ttsEngine === 'gemini'
                        ? 'border-cyan-400 bg-cyan-500/10 text-white font-medium'
                        : 'border-slate-800 bg-slate-900 text-slate-400'
                    }`}
                  >
                    <div className="font-semibold text-cyan-300">Gemini Cloud HD Voice</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Real-time natural talking voice
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ttsEngine: 'browser' })}
                    className={`p-3 rounded-xl border text-left text-xs transition cursor-pointer ${
                      settings.ttsEngine === 'browser'
                        ? 'border-cyan-400 bg-cyan-500/10 text-white font-medium'
                        : 'border-slate-800 bg-slate-900 text-slate-400'
                    }`}
                  >
                    <div className="font-semibold text-emerald-300">Fast Browser Voice</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Ultra-low latency local playback
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-slate-300">Voice Playback Speed</span>
                  <span className="text-cyan-400 font-mono tabular-nums">{settings.voiceSpeed}x</span>
                </div>
                <input
                  type="range"
                  min="0.8"
                  max="1.4"
                  step="0.05"
                  value={settings.voiceSpeed}
                  onChange={(e) => onUpdateSettings({ voiceSpeed: parseFloat(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-slate-300">Voice Pitch (Tone)</span>
                  <span className="text-cyan-400 font-mono tabular-nums">{(settings.voicePitch ?? 1.0).toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min="0.8"
                  max="1.25"
                  step="0.05"
                  value={settings.voicePitch ?? 1.0}
                  onChange={(e) => onUpdateSettings({ voicePitch: parseFloat(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Applies to standard &amp; buffered cloud speech while keeping Live Voice crystal-clear.
                </p>
              </div>

              <div>
                <label className="text-xs text-slate-300 block mb-1">Response Language Preset</label>
                <select
                  value={settings.languageMode || 'auto'}
                  onChange={(e) =>
                    onUpdateSettings({
                      languageMode: e.target.value as any,
                    })
                  }
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200"
                >
                  <option value="auto">Auto (Match whatever language you speak/type)</option>
                  <option value="en">English</option>
                  <option value="te">Telugu (తెలుగు)</option>
                  <option value="hi">Hindi (हिंदी)</option>
                  <option value="ta">Tamil (தமிழ்)</option>
                  <option value="hinglish">Hinglish (Hindi + English mix)</option>
                  <option value="kn">Kannada (ಕನ್ನಡ)</option>
                  <option value="ml">Malayalam (മലയാളം)</option>
                  <option value="mr">Marathi (मराठी)</option>
                  <option value="bn">Bengali (বাংলা)</option>
                  <option value="ur">Urdu (اردو)</option>
                </select>
              </div>

              <div>
                <label className="text-xs text-slate-300 block mb-1">Cloud Voice Persona</label>
                <select
                  value={settings.voiceName || 'Charon'}
                  onChange={(e) => onUpdateSettings({ voiceName: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200"
                >
                  <option value="Charon">Charon (Deep dignified elder male — Modi default)</option>
                  <option value="Fenrir">Fenrir (Authoritative deep baritone)</option>
                  <option value="Zephyr">Zephyr (Clear, balanced assistant)</option>
                  <option value="Puck">Puck (Energetic, engaging tutor)</option>
                  <option value="Kore">Kore (Warm, intellectual female tone)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Voice Interaction & Barge-In */}
          <div className="space-y-3">
            <h4 className="text-xs font-mono text-cyan-400 flex items-center gap-1.5 uppercase">
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Voice Interaction &amp; Barge-In</span>
            </h4>

            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 space-y-4">
              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-slate-200 block">
                    Continuous Hands-Free Conversation
                  </span>
                  <p className="text-[11px] text-slate-400">
                    Automatically re-opens listening after the assistant speaks.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.handsFree}
                  onChange={(e) => onUpdateSettings({ handsFree: e.target.checked })}
                  className="w-4 h-4 accent-cyan-400 rounded shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-4 pt-2 border-t border-slate-800 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-slate-200 block">
                    Real-time Voice Barge-in (Interruption)
                  </span>
                  <p className="text-[11px] text-slate-400">
                    Say &ldquo;ok&rdquo;, &ldquo;sorry&rdquo;, or speak while the avatar is talking to pause and listen.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.interruptibility}
                  onChange={(e) => onUpdateSettings({ interruptibility: e.target.checked })}
                  className="w-4 h-4 accent-cyan-400 rounded shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-4 pt-2 border-t border-slate-800 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-slate-200 block">
                    Wake Word Call Start (&ldquo;Hey Modi&rdquo; / &ldquo;Hi Modi ji&rdquo;)
                  </span>
                  <p className="text-[11px] text-slate-400">
                    Automatically starts Live Voice when you say &ldquo;Hey Modi&rdquo; or &ldquo;Hi Modi ji&rdquo; while idle.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.wakeWordEnabled}
                  onChange={(e) => onUpdateSettings({ wakeWordEnabled: e.target.checked })}
                  className="w-4 h-4 accent-cyan-400 rounded shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-4 pt-2 border-t border-slate-800 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-slate-200 block">
                    Live Web Grounding
                  </span>
                  <p className="text-[11px] text-slate-400">
                    Connects to real-time web search for up-to-date facts and citations.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.webSearchEnabled}
                  onChange={(e) => onUpdateSettings({ webSearchEnabled: e.target.checked })}
                  className="w-4 h-4 accent-cyan-400 rounded shrink-0"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-100">Application Feature Report (PDF)</div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Read the full 10-section app guide or download/share it as a PDF.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {onOpenFeaturesReport && (
                <button
                  type="button"
                  onClick={onOpenFeaturesReport}
                  className="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                  <span>Open Report</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleDirectDownload}
                disabled={downloadingPdf}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" aria-hidden="true" />
                ) : (
                  <FileDown className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                )}
                <span>Download / Share PDF</span>
              </button>
            </div>
          </div>
          {pdfNotice && (
            <p className="text-[11px] text-cyan-300 bg-cyan-950/40 border border-cyan-500/25 rounded-lg px-3 py-1.5">
              {pdfNotice}
            </p>
          )}
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
