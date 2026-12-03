import type { Viseme } from "../types/avatar";

export interface AcousticVisemeReading {
  openness: number; // 0..1
  viseme: Viseme;
}

/**
 * Classifies live audio from an AnalyserNode into real-time mouth openness (0..1)
 * and speech visemes (A, E, I, O, U, M, F, V, W, rest) using RMS loudness,
 * zero-crossing rate, and F1/F2/HF spectral band ratios.
 */
export function analyzeAudioViseme(
  analyser: AnalyserNode,
  sampleRate: number,
  timeData: Uint8Array<ArrayBuffer>,
  freqData: Uint8Array<ArrayBuffer>,
  prevOpenness: number,
  prevViseme: Viseme
): AcousticVisemeReading {
  analyser.getByteTimeDomainData(timeData);
  analyser.getByteFrequencyData(freqData);

  let sumSquares = 0;
  let zeroCrossings = 0;
  let prevSample = (timeData[0] - 128) / 128;

  for (let i = 0; i < timeData.length; i++) {
    const s = (timeData[i] - 128) / 128;
    sumSquares += s * s;
    if ((s >= 0 && prevSample < 0) || (s < 0 && prevSample >= 0)) {
      zeroCrossings++;
    }
    prevSample = s;
  }

  const rms = Math.sqrt(sumSquares / timeData.length);

  // Strict noise/silence gate: close mouth immediately when speech stops
  if (rms < 0.011) {
    const decayed = prevOpenness * 0.25;
    if (decayed < 0.03) {
      return { openness: 0, viseme: "rest" };
    }
    return { openness: decayed, viseme: prevViseme };
  }

  const targetOpen = Math.min(1, Math.max(0, (rms - 0.011) * 6.2));
  // Fast attack, smooth natural release
  const alpha = targetOpen > prevOpenness ? 0.68 : 0.42;
  const openness = prevOpenness * (1 - alpha) + targetOpen * alpha;

  const binHz = sampleRate / analyser.fftSize;
  const bandEnergy = (lowHz: number, highHz: number): number => {
    const start = Math.max(1, Math.floor(lowHz / binHz));
    const end = Math.min(freqData.length - 1, Math.ceil(highHz / binHz));
    if (end <= start) return 0;
    let sum = 0;
    for (let i = start; i <= end; i++) {
      sum += freqData[i];
    }
    return sum / (end - start + 1);
  };

  const lowFund = bandEnergy(90, 320); // Nasal / bilabial & closed rounded fundamental
  const f1 = bandEnergy(320, 880); // Jaw openness formant (A, O)
  const f2 = bandEnergy(950, 2450); // Front vowel spread formant (E, I)
  const hf = bandEnergy(2700, 7200); // Fricatives (F, V, S)
  const total = lowFund + f1 + f2 + hf + 1e-5;

  const zcr = zeroCrossings / timeData.length;
  const hfRatio = hf / total;
  const f1Ratio = f1 / total;
  const f2Ratio = f2 / total;
  const lowRatio = lowFund / total;

  let viseme: Viseme = "A";

  if (hfRatio > 0.24 && zcr > 0.14) {
    // Labiodental / unvoiced-voiced fricative distinction
    viseme = lowRatio > 0.2 ? "V" : "F";
  } else if (rms < 0.036 && lowRatio > 0.42 && hfRatio < 0.1) {
    // Soft voiced bilabial closure (M/B/P murmur)
    viseme = "M";
  } else if (lowRatio > 0.38 && f2Ratio < 0.19) {
    viseme = openness < 0.34 ? "W" : "U";
  } else if (f2Ratio > f1Ratio * 1.08) {
    viseme = openness > 0.44 ? "E" : "I";
  } else if (f1Ratio > 0.33 && f2Ratio < 0.24) {
    viseme = "O";
  } else if (openness > 0.38) {
    viseme = "A";
  } else {
    viseme = "E";
  }

  return { openness, viseme };
}

/**
 * Converts plain English text into an ordered sequence of articulatory visemes
 * covering A, E, I, O, U, M, F, V, W for timed/browser-speech lip synchronization.
 */
export function textToVisemeSequence(text: string): Viseme[] {
  const clean = text.toLowerCase().replace(/[^a-z\s]/g, " ");
  const out: Viseme[] = [];

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1] ?? "";

    if (ch === " ") {
      if (out[out.length - 1] !== "rest") out.push("rest");
      continue;
    }

    // Common digraphs
    if (ch === "o" && (next === "o" || next === "u" || next === "w")) {
      out.push(next === "w" ? "W" : "U");
      i++;
      continue;
    }
    if (ch === "e" && (next === "e" || next === "a")) {
      out.push("I");
      i++;
      continue;
    }
    if (ch === "a" && next === "r") {
      out.push("A");
      i++;
      continue;
    }

    if (ch === "m" || ch === "b" || ch === "p") {
      out.push("M");
    } else if (ch === "f") {
      out.push("F");
    } else if (ch === "v") {
      out.push("V");
    } else if (ch === "w" || ch === "q") {
      out.push("W");
    } else if (ch === "a") {
      out.push("A");
    } else if (ch === "e") {
      out.push("E");
    } else if (ch === "i" || ch === "y") {
      out.push("I");
    } else if (ch === "o") {
      out.push("O");
    } else if (ch === "u") {
      out.push("U");
    }
  }

  return out.length > 0 ? out : ["A", "O", "U"];
}
