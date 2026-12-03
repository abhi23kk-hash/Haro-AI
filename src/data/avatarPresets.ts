import type {
  AvatarConfig,
  BackdropPalette,
  DeliveryStyle,
  HairPalette,
  HairStyle,
  OutfitPalette,
  SkinPalette,
  VoiceName,
} from "../types/avatar";

export const SKIN_PALETTES: SkinPalette[] = [
  { id: "porcelain", label: "Porcelain", base: "#F7D9C8", shadow: "#E4B8A1", cheek: "#F1A79B" },
  { id: "sand", label: "Warm Sand", base: "#E9BE9F", shadow: "#D19B77", cheek: "#E28E7B" },
  { id: "honey", label: "Golden Honey", base: "#D59D73", shadow: "#B87A50", cheek: "#CA745B" },
  { id: "chestnut", label: "Chestnut", base: "#A9714B", shadow: "#875231", cheek: "#9E5340" },
  { id: "espresso", label: "Deep Espresso", base: "#6F4632", shadow: "#523020", cheek: "#7A3D34" },
];

export const HAIR_PALETTES: HairPalette[] = [
  { id: "silver-white", label: "Silver White", color: "#E8ECF2" },
  { id: "silver", label: "Silver Slate", color: "#9AA2B1" },
  { id: "obsidian", label: "Obsidian", color: "#1B1D24" },
  { id: "espresso", label: "Dark Roast", color: "#3B2820" },
  { id: "auburn", label: "Auburn", color: "#8B3E2B" },
  { id: "honey", label: "Honey Blonde", color: "#C99A5B" },
];

export const HAIR_STYLES: { id: HairStyle; label: string }[] = [
  { id: "waves", label: "Soft Waves" },
  { id: "crop", label: "Classic Crop" },
  { id: "curly", label: "Curly Crown" },
  { id: "bob", label: "Sleek Bob" },
];

export const OUTFIT_PALETTES: OutfitPalette[] = [
  { id: "charcoal", label: "Charcoal", color: "#2B2D32" },
  { id: "slate-jacket", label: "Slate Blue", color: "#2C4461" },
  { id: "saffron", label: "Warm Ochre", color: "#C47429" },
  { id: "cobalt", label: "Cobalt", color: "#2563EB" },
  { id: "sage", label: "Studio Sage", color: "#3F6D5B" },
];

export const BACKDROP_PALETTES: BackdropPalette[] = [
  { id: "navy", label: "Navy Studio", color: "#0A162C" },
  { id: "white", label: "Pure White", color: "#FFFFFF" },
  { id: "mist", label: "Cool White", color: "#F4F5F7" },
  { id: "charcoal", label: "Dark Studio", color: "#1B1C1E" },
];

export const PORTRAIT_BACKDROPS: BackdropPalette[] = BACKDROP_PALETTES;

export const VOICE_OPTIONS: { id: VoiceName; label: string; character: string }[] = [
  { id: "Kore", label: "Kore", character: "Clear, warm & articulate" },
  { id: "Zephyr", label: "Zephyr", character: "Bright, airy & approachable" },
  { id: "Puck", label: "Puck", character: "Lively, energetic & crisp" },
  { id: "Charon", label: "Charon", character: "Deep, calm elder male" },
  { id: "Fenrir", label: "Fenrir", character: "Rich, resonant & poised" },
];

export const DELIVERY_STYLES: { id: DeliveryStyle; label: string }[] = [
  { id: "warm", label: "Warm & Friendly" },
  { id: "cheerful", label: "Cheerful" },
  { id: "calm", label: "Calm & Gentle" },
  { id: "playful", label: "Playful" },
];

export const AVATAR_PRESETS: AvatarConfig[] = [
  {
    name: "Modi",
    model: "modi",
    portraitFraming: "bust",
    skinTone: "#E4B28E",
    skinShadow: "#C48A64",
    cheekColor: "#D4886E",
    hairStyle: "crop",
    hairColor: "#ECEEF2",
    outfitColor: OUTFIT_PALETTES[0].color,
    eyewear: "rectangular",
    backdropColor: BACKDROP_PALETTES[0].color,
    voiceName: "Charon",
    deliveryStyle: "warm",
  },
  {
    name: "Maya",
    model: "classic",
    portraitFraming: "bust",
    skinTone: SKIN_PALETTES[1].base,
    skinShadow: SKIN_PALETTES[1].shadow,
    cheekColor: SKIN_PALETTES[1].cheek,
    hairStyle: "waves",
    hairColor: HAIR_PALETTES[3].color,
    outfitColor: OUTFIT_PALETTES[1].color,
    eyewear: "round",
    backdropColor: BACKDROP_PALETTES[0].color,
    voiceName: "Kore",
    deliveryStyle: "warm",
  },
  {
    name: "Leo",
    model: "classic",
    portraitFraming: "bust",
    skinTone: SKIN_PALETTES[3].base,
    skinShadow: SKIN_PALETTES[3].shadow,
    cheekColor: SKIN_PALETTES[3].cheek,
    hairStyle: "crop",
    hairColor: HAIR_PALETTES[2].color,
    outfitColor: OUTFIT_PALETTES[3].color,
    eyewear: "none",
    backdropColor: BACKDROP_PALETTES[3].color,
    voiceName: "Puck",
    deliveryStyle: "cheerful",
  },
  {
    name: "Sora",
    model: "classic",
    portraitFraming: "bust",
    skinTone: SKIN_PALETTES[0].base,
    skinShadow: SKIN_PALETTES[0].shadow,
    cheekColor: SKIN_PALETTES[0].cheek,
    hairStyle: "bob",
    hairColor: HAIR_PALETTES[1].color,
    outfitColor: OUTFIT_PALETTES[4].color,
    eyewear: "tortoise",
    backdropColor: BACKDROP_PALETTES[1].color,
    voiceName: "Zephyr",
    deliveryStyle: "calm",
  },
];
