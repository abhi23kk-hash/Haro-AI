import React from "react";
import {
  AVATAR_PRESETS,
  BACKDROP_PALETTES,
  DELIVERY_STYLES,
  HAIR_PALETTES,
  HAIR_STYLES,
  OUTFIT_PALETTES,
  PORTRAIT_BACKDROPS,
  SKIN_PALETTES,
  VOICE_OPTIONS,
} from "../data/avatarPresets";
import type {
  AudioEngine,
  AvatarConfig,
  AvatarModelType,
  DeliveryStyle,
  EyewearStyle,
  PortraitFraming,
  VoiceName,
} from "../types/avatar";

interface StudioControlsProps {
  config: AvatarConfig;
  engine: AudioEngine;
  onChangeConfig: (patch: Partial<AvatarConfig>) => void;
  onApplyPreset: (preset: AvatarConfig) => void;
  onChangeEngine: (engine: AudioEngine) => void;
}

const EYEWEAR_OPTIONS: { id: EyewearStyle; label: string }[] = [
  { id: "rectangular", label: "Rectangular" },
  { id: "round", label: "Round Wire" },
  { id: "tortoise", label: "Tortoise" },
  { id: "none", label: "None" },
];

const MODEL_OPTIONS: { id: AvatarModelType; label: string }[] = [
  { id: "modi", label: "Modi" },
  { id: "classic", label: "Classic" },
];

const FRAMING_OPTIONS: { id: PortraitFraming; label: string }[] = [
  { id: "bust", label: "Full Bust" },
  { id: "closeup", label: "Close-Up" },
];

export const StudioControls: React.FC<StudioControlsProps> = ({
  config,
  engine,
  onChangeConfig,
  onApplyPreset,
  onChangeEngine,
}) => {
  return (
    <div className="bg-[#0D182E] border border-[#1E3356] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-7 h-full">
      {/* Quick Presets */}
      <section id="presets-section" aria-labelledby="presets-heading">
        <div className="flex items-baseline justify-between mb-3">
          <h2
            id="presets-heading"
            className="text-sm font-semibold text-[#F1F5F9]"
          >
            Character Presets
          </h2>
          <span className="text-xs text-[#94A3B8]">Instant look &amp; voice</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {AVATAR_PRESETS.map((preset) => {
            const isActive =
              config.name === preset.name &&
              config.model === preset.model &&
              config.voiceName === preset.voiceName &&
              (preset.model === "modi" ||
                (config.skinTone === preset.skinTone &&
                  config.hairStyle === preset.hairStyle &&
                  config.hairColor === preset.hairColor &&
                  config.outfitColor === preset.outfitColor &&
                  config.eyewear === preset.eyewear));
            return (
              <button
                key={preset.name}
                type="button"
                onClick={() => onApplyPreset(preset)}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-2.5 ${
                  isActive
                    ? "border-[#22D3EE] bg-[#0B2A42] text-[#67E8F9]"
                    : "border-[#1E3356] bg-[#12213D] text-[#E2E8F0] hover:border-[#22D3EE]/50"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/20"
                  style={{ backgroundColor: preset.outfitColor }}
                />
                <span className="text-sm font-medium truncate">
                  {preset.name}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <hr className="border-[#1E3356]" />

      {/* Voice & Delivery */}
      <section
        id="voice-section"
        aria-labelledby="voice-heading"
        className="space-y-5"
      >
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h2
            id="voice-heading"
            className="text-sm font-semibold text-[#F1F5F9]"
          >
            Voice &amp; Delivery
          </h2>
          <div
            role="group"
            aria-label="Audio Engine"
            className="inline-flex items-center p-1 bg-[#12213D] rounded-lg border border-[#1E3356]"
          >
            <button
              type="button"
              onClick={() => onChangeEngine("studio")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                engine === "studio"
                  ? "bg-[#22D3EE] text-[#04101E] font-semibold"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              Studio Voice
            </button>
            <button
              type="button"
              onClick={() => onChangeEngine("browser")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                engine === "browser"
                  ? "bg-[#22D3EE] text-[#04101E] font-semibold"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              Browser Voice
            </button>
          </div>
        </div>

        {/* Voice Persona */}
        <div>
          <label className="block text-xs font-medium text-[#94A3B8] mb-2">
            Voice Persona
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {VOICE_OPTIONS.map((voice) => {
              const selected = config.voiceName === voice.id;
              return (
                <button
                  key={voice.id}
                  type="button"
                  disabled={engine === "browser"}
                  onClick={() =>
                    onChangeConfig({ voiceName: voice.id as VoiceName })
                  }
                  className={`min-h-[42px] px-3 py-2 rounded-xl border text-left transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    selected
                      ? "border-[#22D3EE] bg-[#0B2A42] text-[#67E8F9]"
                      : "border-[#1E3356] bg-[#12213D] text-[#E2E8F0] hover:border-[#22D3EE]/50"
                  }`}
                >
                  <div className="text-sm font-medium whitespace-nowrap truncate">
                    {voice.label}
                  </div>
                  <div
                    className={`text-[11px] truncate ${
                      selected ? "text-[#A5F3FC]/80" : "text-[#94A3B8]"
                    }`}
                  >
                    {voice.character}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Delivery Tone */}
        <div>
          <label className="block text-xs font-medium text-[#94A3B8] mb-2">
            Greeting Expression
          </label>
          <div className="grid grid-cols-2 gap-2">
            {DELIVERY_STYLES.map((style) => {
              const selected = config.deliveryStyle === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  onClick={() =>
                    onChangeConfig({
                      deliveryStyle: style.id as DeliveryStyle,
                    })
                  }
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? "border-[#22D3EE] bg-[#06B6D4] text-[#04101E] font-semibold"
                      : "border-[#1E3356] bg-[#12213D] text-[#E2E8F0] hover:border-[#22D3EE]/50"
                  }`}
                >
                  {style.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <hr className="border-[#1E3356]" />

      {/* Appearance */}
      <section
        id="appearance-section"
        aria-labelledby="appearance-heading"
        className="space-y-4"
      >
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h2
            id="appearance-heading"
            className="text-sm font-semibold text-[#F1F5F9]"
          >
            {config.model === "modi" ? "Stage & Framing" : "Avatar Appearance"}
          </h2>

          <div
            role="group"
            aria-label="Avatar model style"
            className="inline-flex items-center p-1 bg-[#12213D] rounded-lg border border-[#1E3356]"
          >
            {MODEL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeConfig({ model: opt.id })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  config.model === opt.id
                    ? "bg-[#22D3EE] text-[#04101E] font-semibold"
                    : "text-[#94A3B8] hover:text-[#F1F5F9]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {config.model === "modi" ? (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-2">
                Portrait Framing
              </label>
              <div className="grid grid-cols-2 gap-2">
                {FRAMING_OPTIONS.map((item) => {
                  const selected = config.portraitFraming === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        onChangeConfig({ portraitFraming: item.id })
                      }
                      className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? "border-[#22D3EE] bg-[#0B2A42] text-[#67E8F9]"
                          : "border-[#1E3356] bg-[#12213D] text-[#E2E8F0] hover:border-[#22D3EE]/50"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#94A3B8] mb-2">
                Studio Backdrop
              </span>
              <div className="flex items-center gap-2.5 flex-wrap">
                {PORTRAIT_BACKDROPS.map((bg) => {
                  const selected = config.backdropColor === bg.color;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() =>
                        onChangeConfig({ backdropColor: bg.color })
                      }
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? "border-[#22D3EE] bg-[#0B2A42] text-[#67E8F9]"
                          : "border-[#1E3356] bg-[#12213D] text-[#E2E8F0] hover:border-[#22D3EE]/50"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-3.5 h-3.5 rounded-full border border-white/25"
                        style={{ backgroundColor: bg.color }}
                      />
                      <span>{bg.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Hair Style */}
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-2">
                Hair Style
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {HAIR_STYLES.map((style) => {
                  const selected = config.hairStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => onChangeConfig({ hairStyle: style.id })}
                      className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? "border-[#22D3EE] bg-[#0B2A42] text-[#67E8F9]"
                          : "border-[#1E3356] bg-[#12213D] text-[#E2E8F0] hover:border-[#22D3EE]/50"
                      }`}
                    >
                      {style.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Eyewear */}
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-2">
                Eyewear
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {EYEWEAR_OPTIONS.map((item) => {
                  const selected = config.eyewear === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onChangeConfig({ eyewear: item.id })}
                      className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? "border-[#22D3EE] bg-[#0B2A42] text-[#67E8F9]"
                          : "border-[#1E3356] bg-[#12213D] text-[#E2E8F0] hover:border-[#22D3EE]/50"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Swatches */}
            <div className="grid grid-cols-2 gap-4 pt-1">
              <div>
                <span className="block text-xs font-medium text-[#94A3B8] mb-2">
                  Skin Tone
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {SKIN_PALETTES.map((skin) => {
                    const selected = config.skinTone === skin.base;
                    return (
                      <button
                        key={skin.id}
                        type="button"
                        title={skin.label}
                        aria-label={`Skin tone: ${skin.label}`}
                        onClick={() =>
                          onChangeConfig({
                            skinTone: skin.base,
                            skinShadow: skin.shadow,
                            cheekColor: skin.cheek,
                          })
                        }
                        className={`w-7 h-7 rounded-full border transition-transform duration-150 cursor-pointer ${
                          selected
                            ? "ring-2 ring-[#22D3EE] ring-offset-2 ring-offset-[#0D182E] border-white/25 scale-105"
                            : "border-white/20 hover:scale-105"
                        }`}
                        style={{ backgroundColor: skin.base }}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#94A3B8] mb-2">
                  Hair Color
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {HAIR_PALETTES.map((hair) => {
                    const selected = config.hairColor === hair.color;
                    return (
                      <button
                        key={hair.id}
                        type="button"
                        title={hair.label}
                        aria-label={`Hair color: ${hair.label}`}
                        onClick={() =>
                          onChangeConfig({ hairColor: hair.color })
                        }
                        className={`w-7 h-7 rounded-full border transition-transform duration-150 cursor-pointer ${
                          selected
                            ? "ring-2 ring-[#22D3EE] ring-offset-2 ring-offset-[#0D182E] border-white/25 scale-105"
                            : "border-white/20 hover:scale-105"
                        }`}
                        style={{ backgroundColor: hair.color }}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#94A3B8] mb-2">
                  Outfit
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {OUTFIT_PALETTES.map((outfit) => {
                    const selected = config.outfitColor === outfit.color;
                    return (
                      <button
                        key={outfit.id}
                        type="button"
                        title={outfit.label}
                        aria-label={`Outfit color: ${outfit.label}`}
                        onClick={() =>
                          onChangeConfig({ outfitColor: outfit.color })
                        }
                        className={`w-7 h-7 rounded-full border transition-transform duration-150 cursor-pointer ${
                          selected
                            ? "ring-2 ring-[#22D3EE] ring-offset-2 ring-offset-[#0D182E] border-white/25 scale-105"
                            : "border-white/20 hover:scale-105"
                        }`}
                        style={{ backgroundColor: outfit.color }}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#94A3B8] mb-2">
                  Backdrop
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {BACKDROP_PALETTES.map((bg) => {
                    const selected = config.backdropColor === bg.color;
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        title={bg.label}
                        aria-label={`Backdrop: ${bg.label}`}
                        onClick={() =>
                          onChangeConfig({ backdropColor: bg.color })
                        }
                        className={`w-7 h-7 rounded-full border transition-transform duration-150 cursor-pointer ${
                          selected
                            ? "ring-2 ring-[#22D3EE] ring-offset-2 ring-offset-[#0D182E] border-white/25 scale-105"
                            : "border-white/20 hover:scale-105"
                        }`}
                        style={{ backgroundColor: bg.color }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
