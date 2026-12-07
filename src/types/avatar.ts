export type VoiceName = "Kore" | "Zephyr" | "Puck" | "Charon" | "Fenrir";

export type DeliveryStyle = "warm" | "cheerful" | "calm" | "playful";

export type AudioEngine = "studio" | "browser";

export type HairStyle = "crop" | "waves" | "curly" | "bob";

export type EyewearStyle = "none" | "rectangular" | "round" | "tortoise";

export type AvatarModelType = "modi" | "classic";

export type PortraitFraming = "bust" | "closeup";

export type Viseme =
  | "rest"
  | "A"
  | "E"
  | "I"
  | "O"
  | "U"
  | "M"
  | "F"
  | "V"
  | "W"
  | "smile";

export type AssistantState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

export type AvatarReaction =
  | "neutral"
  | "happy"
  | "curious"
  | "affirm"
  | "thoughtful";

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ConversationMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources?: GroundingSource[];
  timestamp: number;
}

export interface AvatarConfig {
  name: string;
  model: AvatarModelType;
  portraitFraming: PortraitFraming;
  skinTone: string;
  skinShadow: string;
  cheekColor: string;
  hairStyle: HairStyle;
  hairColor: string;
  outfitColor: string;
  eyewear: EyewearStyle;
  backdropColor: string;
  voiceName: VoiceName;
  deliveryStyle: DeliveryStyle;
}

export interface SkinPalette {
  id: string;
  label: string;
  base: string;
  shadow: string;
  cheek: string;
}

export interface HairPalette {
  id: string;
  label: string;
  color: string;
}

export interface OutfitPalette {
  id: string;
  label: string;
  color: string;
}

export interface BackdropPalette {
  id: string;
  label: string;
  color: string;
}
