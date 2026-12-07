/**
 * Image Generation Intent Detector & Prompt Extractor
 * Identifies conversational image requests such as:
 * - "Generate an image of a cat"
 * - "Create an image of a futuristic city"
 * - "Make a picture of a robot"
 * - "Draw a cyberpunk car"
 * - "Create a realistic photo of a mountain"
 * - "Generate a logo for a bookstore"
 * - "Make an illustration of a dragon"
 * - "Create a poster of space exploration"
 * - "Generate a picture of a black Lamborghini"
 * - "Generate an image of a red apple on a white table"
 */

export interface ImageIntentResult {
  isImageIntent: boolean;
  prompt: string;
  title: string;
}

export interface RealPhotoIntentResult {
  isRealPhotoIntent: boolean;
  query: string;
  targetUrl?: string;
  title: string;
}

const CREATIVE_OR_FICTIONAL_GUARD =
  /\b(cyberpunk|futuristic|sci-fi|scifi|fantasy|anime|manga|cartoon|watercolor|oil\s+painting|sketch|3d\s+render|pixel\s+art|abstract|surreal|dragon|unicorn|alien|spaceship|robot|monster|superhero|wallpaper|logo\s+for\s+my|ai\s+generated|ai\s+art|illustration|painting|drawing|draw|paint|illustrate)\b/i;

const PRONOUN_OR_EMPTY_QUERY_REGEX =
  /^(?:it|that|this|one|them|same|the\s+same|above|previous|that\s+one|real\s+one|google|wikipedia|wikimedia|web|internet|photo|image|picture|pic)$/i;

function cleanExtractedRealQuery(raw: string): string {
  return (raw || '')
    .replace(/https?:\/\/[^\s<>"'`)\]]+/gi, ' ')
    .replace(/^(?:hey\s+)?(?:modi|aura|assistant|jarvis)[,\s]*/i, '')
    .replace(/^(?:can\s+you|could\s+you|would\s+you|please)\s+/i, '')
    .replace(
      /\b(?:please|fetch|find|search|look\s+up|get|show|bring|pull|give|send|provide|display|generate|create|make|extract|take|for\s+me|me)\b/gi,
      ' '
    )
    .replace(
      /\b(?:real\s+one|actual\s+one|original\s+one|official\s+one|real|actual|original|official)\b/gi,
      ' '
    )
    .replace(
      /\b(?:from|on|via)\s+(?:google\s+images?|google|wikipedia|wikimedia|wiki|web|the\s+web|internet|the\s+internet|official\s+(?:site|website|page)|that\s+page|this\s+page|a\s+particular\s+page|particular\s+page|a\s+page|page|website|site)\b/gi,
      ' '
    )
    .replace(/\b(?:the|a|an|of|for|from|photo|photos|photograph|photographs|picture|pictures|image|images|pic|pics)\b/gi, ' ')
    .replace(/[.!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveRealPhotoFollowUpQuery(
  rawQuery: string,
  recentMessages: Array<{ role?: string; text?: string; visualContent?: any }> = []
): string {
  const cleaned = cleanExtractedRealQuery(rawQuery);
  if (cleaned && !PRONOUN_OR_EMPTY_QUERY_REGEX.test(cleaned)) {
    return cleaned;
  }

  for (let i = recentMessages.length - 1; i >= 0 && i >= recentMessages.length - 8; i--) {
    const m = recentMessages[i];
    if (!m) continue;
    if (m.visualContent?.title && typeof m.visualContent.title === 'string') {
      const vcCleaned = cleanExtractedRealQuery(m.visualContent.title);
      if (vcCleaned && !PRONOUN_OR_EMPTY_QUERY_REGEX.test(vcCleaned)) {
        return vcCleaned;
      }
    }
    if (m.role === 'user' && m.text) {
      const prevCleaned = cleanExtractedRealQuery(m.text);
      if (prevCleaned && !PRONOUN_OR_EMPTY_QUERY_REGEX.test(prevCleaned) && prevCleaned.length >= 2) {
        return prevCleaned;
      }
    }
  }

  return cleaned;
}

export const REAL_WORLD_ENTITY_REGEX =
  /\b(college|university|institute|school|campus|temple|mandir|church|mosque|gurudwara|shrine|monument|statue|bust|idol|palace|fort|museum|tower|bridge|god|goddess|deity|lord\s+\w+|tirupati|tirupathi|balaji|venkateswara|shiva|shiv|adiyogi|mahadev|krishna|rama|hanuman|ganesha|ganesh|ganapathi|ganapati|vinayaka|durga|lakshmi|saraswati|murugan|ayyappa|basava|basavanagudi|basvangudi|dodda|doda|nandi|chamundi|gudi|swamy|eshwara|narayana|sai\s*baba|lalbagh|cubbon|iskcon|vidhana\s*soudha|cmrit|iit|nit|bits|isro|nasa|taj\s+mahal|coimbatore|coiambatore|bangalore|banglore|bengaluru|mysore|mysuru|stadium|airport|station|[a-z]{3,}(?:ganapathi|ganapati|ganesha|gudi|temple|statue|palace|college|university))\b/i;

export function detectRealPhotoIntent(input: string): RealPhotoIntentResult {
  const text = (input || '').trim();
  if (!text) {
    return { isRealPhotoIntent: false, query: '', title: '' };
  }

  const lower = text.toLowerCase();
  if (
    /\b(state diagram|turing machine|turiing machine|flowchart|flow chart|sequence diagram|er diagram|class diagram|block diagram|architecture diagram|uml|dfa|nfa|automata|finite automaton|pushdown automaton)\b/i.test(
      lower
    ) ||
    /\b(quiz me|flashcards?|write code|write python|explain how|explain what|tell me about|history of|what is|who is|why is|how does)\b/i.test(lower)
  ) {
    return { isRealPhotoIntent: false, query: '', title: '' };
  }

  const urlMatch = text.match(/https?:\/\/[^\s<>"'`)\]]+/i);
  const targetUrl = urlMatch ? urlMatch[0].replace(/[.,;:!?)]+$/, '') : undefined;

  const asksVisualWord =
    /\b(image|images|photo|photos|photograph|photographs|picture|pictures|pic|pics|logo|campus\s+view)\b/i.test(
      lower
    );

  // Case 1: User pasted a specific webpage URL and asked for a photo/image from it
  if (targetUrl && asksVisualWord) {
    const cleanedQuery = cleanExtractedRealQuery(text);
    let domainTitle = 'Webpage Photo';
    try {
      domainTitle = `Photo from ${new URL(targetUrl).hostname.replace(/^www\./, '')}`;
    } catch {}

    const title = cleanedQuery
      ? `${cleanedQuery.charAt(0).toUpperCase() + cleanedQuery.slice(1, 36)}`
      : domainTitle;

    return {
      isRealPhotoIntent: true,
      query: cleanedQuery,
      targetUrl,
      title,
    };
  }

  // Case 2: Explicit request for a real / actual / original / official / Google / web-sourced photo
  const explicitRealModifier =
    /\b(real\s+one|actual\s+one|original\s+one|official\s+one|real\s+(?:photo|photograph|picture|image|pic|view)|actual\s+(?:photo|photograph|picture|image|pic)|original\s+(?:photo|photograph|picture|image|pic)|official\s+(?:photo|photograph|picture|image|pic|logo)|(?:photo|photograph|picture|image|pic|it|one|that)\s+(?:from|on|via)\s+(?:google(?:\s+images?)?|wikipedia|wikimedia|wiki|web|the\s+web|internet|the\s+internet|official\s+(?:site|website|page)|that\s+page|this\s+page|a\s+particular\s+page|a\s+page))\b/i;

  const hasVisualPlusRealWord =
    asksVisualWord && /\b(real|actual|original|official)\b/i.test(lower);

  const realEntityFetchPattern =
    /^(?:(?:hey\s+)?(?:modi|aura)[,\s]*)?(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:(?:fetch|find|search|look\s+up|get|show|give|send|provide|display|bring|pull)\s+(?:me\s+)?(?:an?|the)?\s*)?(?:real\s+|actual\s+|original\s+|official\s+)?(?:photo|photograph|picture|image|pic)\s+(?:of|from|for)\s+(.+)/i;

  const generateOrCreateImagePattern =
    /^(?:(?:hey\s+)?(?:modi|aura)[,\s]*)?(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:generate|create|make)\s+(?:me\s+)?(?:an?|the)?\s*(?:real\s+|actual\s+|original\s+|official\s+)?(?:photo|photograph|picture|image|pic)\s+(?:of|from|for)\s+(.+)/i;

  const hasRealEntityKeyword = REAL_WORLD_ENTITY_REGEX.test(lower);

  const trailingVisualEntityPattern =
    /^(?:(?:hey\s+)?(?:modi|aura)[,\s]*)?(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:fetch|find|search|look\s+up|get|show|give|send|provide|display|bring|pull)\s+(?:me\s+)?(?:an?|the)?\s*(.+?)\s+(?:photo|photograph|picture|image|pic)$/i;

  const subjectPhotoFromPlacePattern =
    /^(?:(?:hey\s+)?(?:modi|aura)[,\s]*)?(?:please\s+)?(?:(?:fetch|find|search|get|show|give|send|provide|display)\s+(?:me\s+)?)?[a-z0-9][a-z0-9\s'-]{1,40}\s+(?:photo|photograph|picture|image|pic)\s+(?:from|of|in|at)\s+[a-z0-9][a-z0-9\s'-]{1,40}$/i;

  const bareLandmarkQuery =
    !asksVisualWord &&
    /\b(statue|bust|temple|mandir|college|campus|palace|fort|monument|adiyogi|cmrit)\b/i.test(lower) &&
    hasRealEntityKeyword &&
    text.split(/\s+/).length <= 6;

  const hasExplicitReal = explicitRealModifier.test(lower) || hasVisualPlusRealWord;
  const fetchMatch = text.match(realEntityFetchPattern);
  const generateMatch = text.match(generateOrCreateImagePattern);
  const trailingFetchMatch = text.match(trailingVisualEntityPattern);
  const subjectPlaceMatch =
    !generateMatch && text.split(/\s+/).length <= 9 && subjectPhotoFromPlacePattern.test(lower);
  const pronounWebFollowUp =
    /^(?:(?:hey\s+)?(?:modi|aura)[,\s]*)?(?:please\s+)?(?:get|fetch|find|search|pull|show|grab|bring)\s+(?:it|that|this|one|the\s+real\s+one)\s+(?:from|on|via)\s+(?:google|web|internet|wikipedia|wikimedia)/i.test(
      text
    );

  if (
    !CREATIVE_OR_FICTIONAL_GUARD.test(lower) &&
    (hasExplicitReal ||
      pronounWebFollowUp ||
      (Boolean(fetchMatch) && !generateMatch && (hasRealEntityKeyword || asksVisualWord)) ||
      (Boolean(generateMatch) && hasRealEntityKeyword) ||
      (Boolean(trailingFetchMatch) && hasRealEntityKeyword) ||
      (asksVisualWord && hasRealEntityKeyword) ||
      subjectPlaceMatch ||
      bareLandmarkQuery)
  ) {
    let query = cleanExtractedRealQuery(text);
    if (!query && fetchMatch?.[1]) {
      query = cleanExtractedRealQuery(fetchMatch[1]);
    } else if (!query && generateMatch?.[1]) {
      query = cleanExtractedRealQuery(generateMatch[1]);
    } else if (!query && trailingFetchMatch?.[1]) {
      query = cleanExtractedRealQuery(trailingFetchMatch[1]);
    }

    let title = query || 'Real Photo';
    if (title.length > 38) {
      title = title.slice(0, 38).replace(/\s+\S*$/, '') + '...';
    }
    title = title.charAt(0).toUpperCase() + title.slice(1);

    return {
      isRealPhotoIntent: true,
      query,
      targetUrl,
      title,
    };
  }

  return { isRealPhotoIntent: false, query: '', title: '' };
}

export function detectImageGenerationIntent(input: string): ImageIntentResult {
  const text = (input || '').trim();
  if (!text) {
    return { isImageIntent: false, prompt: '', title: '' };
  }

  if (/https?:\/\//i.test(text) || detectRealPhotoIntent(text).isRealPhotoIntent) {
    return { isImageIntent: false, prompt: '', title: '' };
  }

  const lower = text.toLowerCase();

  // Negative guards: Explanations, coding requests, general knowledge, and structured technical diagrams
  if (
    lower.startsWith('explain ') ||
    lower.startsWith('what does ') ||
    lower.startsWith('what is ') ||
    lower.startsWith('how to ') ||
    lower.startsWith('why is ') ||
    lower.startsWith('why does ') ||
    lower.includes('write python') ||
    lower.includes('write code') ||
    lower.includes('give me code') ||
    lower.includes('show code') ||
    lower.includes('calculate factorial') ||
    /\b(state diagram|turing machine|turiing machine|flowchart|flow chart|sequence diagram|er diagram|class diagram|block diagram|architecture diagram|uml|dfa|nfa|automata|finite automaton|pushdown automaton)\b/i.test(lower)
  ) {
    return { isImageIntent: false, prompt: '', title: '' };
  }

  // Common wake word / conversational prefixes
  const normalized = text
    .replace(/^(?:hey\s+)?(?:modi|aura|assistant|jarvis)[,\s]*/i, '')
    .replace(/^(?:can\s+you|could\s+you|would\s+you|please)\s+/i, '')
    .trim();

  // Pattern 1: (generate|create|make|produce|render|paint|draw) (me )?(an?|the) [style] (image|picture|photo|photograph|drawing|illustration|painting|logo|poster|artwork|graphic|render) (of|showing|depicting|with|for) ...
  const pattern1 = /^(?:please\s+)?(?:generate|create|make|produce|render|paint|draw|show)\s+(?:me\s+)?(?:an?|a|the)?\s*((?:(?:cartoon|anime|manga|cyberpunk|futuristic|watercolor|oil|digital|3d|pixel|abstract|surreal|ai|artistic|pencil|sketch)\s+){0,2})(?:image|picture|photo|photograph|drawing|illustration|painting|logo|poster|artwork|graphic|render)\s+(?:of|showing|depicting|with|for)\s+(.+)/i;

  // Pattern 2: (draw|paint|illustrate|render) (me )?(a|an)? ...
  const pattern2 = /^(?:please\s+)?(?:draw|paint|illustrate|render)\s+(?:me\s+)?(?:an?|a)?\s*(.+)/i;

  // Pattern 3: (generate|create|make) (a|an) (logo|poster|illustration) (for|of) ...
  const pattern3 = /^(?:please\s+)?(?:generate|create|make)\s+(?:me\s+)?(?:an?|a)\s*(?:logo|poster|illustration)\s+(?:for|of)\s+(.+)/i;

  // Pattern 4: (generate image|create image|image generation|image of|picture of):? ...
  const pattern4 = /^(?:generate\s+image|create\s+image|image\s+generation|image\s+of|picture\s+of)\s*[:\s]\s*(.+)/i;

  // Pattern 5: (generate|create|make) ... (image|picture|illustration|photo|drawing)
  const pattern5 = /^(?:please\s+)?(?:generate|create|make)\s+(?:me\s+)?(.+?)\s+(?:image|picture|illustration|photo|drawing)$/i;

  let prompt = '';
  let match = normalized.match(pattern1);
  if (match && match[2]) {
    prompt = `${(match[1] || '').trim()} ${match[2].trim()}`.trim();
  } else {
    match = normalized.match(pattern2);
    if (match && match[1]) {
      prompt = match[1].trim();
    } else {
      match = normalized.match(pattern3);
      if (match && match[1]) {
        prompt = match[1].trim();
      } else {
        match = normalized.match(pattern4);
        if (match && match[1]) {
          prompt = match[1].trim();
        } else {
          match = normalized.match(pattern5);
          if (match && match[1]) {
            prompt = match[1].trim();
          }
        }
      }
    }
  }

  if (prompt) {
    // Clean up trailing punctuation and ignore bare articles/pronouns with no actual subject
    prompt = prompt.replace(/[.!?]+$/, '').trim();
    if (!prompt || /^(?:a|an|the|some|my|me|this|that|it|one)$/i.test(prompt)) {
      return { isImageIntent: false, prompt: '', title: '' };
    }
    
    // Create clean human-readable title
    let title = prompt;
    if (title.length > 35) {
      title = title.slice(0, 35).replace(/\s+\S*$/, '') + '...';
    }
    title = title.charAt(0).toUpperCase() + title.slice(1);

    return {
      isImageIntent: true,
      prompt,
      title,
    };
  }

  return { isImageIntent: false, prompt: '', title: '' };
}

export interface ImageEditIntentResult {
  isEditIntent: boolean;
  editPrompt: string;
}

export function detectImageEditIntent(
  input: string,
  hasPreviousImage: boolean
): ImageEditIntentResult {
  const text = (input || '').trim();
  if (!text || !hasPreviousImage) {
    return { isEditIntent: false, editPrompt: '' };
  }

  const lower = text.toLowerCase();

  // Never hijack technical diagram refinements, code edits, math, or quizzes
  if (
    /\b(diagram|turing|turiing|dfa|nfa|automata|automaton|flowchart|sequence|uml|mermaid|state|transition|reject state|accept state|code|script|python|javascript|typescript|c\+\+|java|function|class|loop|quiz|flashcard|table|equation|formula)\b/i.test(
      lower
    ) ||
    lower.startsWith('explain ') ||
    lower.startsWith('what is ') ||
    lower.startsWith('why ') ||
    lower.startsWith('how ')
  ) {
    return { isEditIntent: false, editPrompt: '' };
  }

  const normalized = text
    .replace(/^(?:hey\s+)?(?:modi|aura|assistant|jarvis)[,\s]*/i, '')
    .replace(/^(?:can\s+you|could\s+you|would\s+you|please)\s+/i, '')
    .trim();

  const explicitImageEditRegex =
    /(?:edit|modify|update|change|alter|tweak|adjust|transform|restyle|turn|make|add|remove|delete|replace|convert)\b[\s\S]*\b(?:that|this|the|previous|last|generated)?\s*(?:image|picture|photo|photograph|artwork|illustration|render)\b/i;

  const sceneEditRegex =
    /^(?:change|replace|turn|make|convert|add|remove|delete|put|place|switch|set|edit|modify|update|adjust|brighten|darken|recolor|give(?:\s+it)?)\s+(?:the\s+|a\s+|an\s+|its\s+|it\s+|into\s+)?(?:sky|background|lighting|light|weather|time|color|colours|colors|style|sunset|sunrise|night|evening|rain|snow|moon|stars|sun|clouds|trees|outfit|clothes|shirt|dress|hat|glasses|sunglasses|water|ocean|mountain|cyberpunk|anime|watercolor|oil\s+painting|cartoon|realistic|3d|neon|it)\b/i;

  const explicitFromToRegex =
    /^(?:change|turn|make|convert|switch)\s+.+\s+(?:to|into|with)\s+.+/i;

  if (
    explicitImageEditRegex.test(normalized) ||
    sceneEditRegex.test(normalized) ||
    (explicitFromToRegex.test(normalized) && !/\b(?:celsius|fahrenheit|km|miles|meters|binary|hex|decimal|pdf|docx|word|tone|language|hindi|telugu|english|spanish|french)\b/i.test(lower))
  ) {
    return {
      isEditIntent: true,
      editPrompt: normalized.replace(/[.!?]+$/, '').trim(),
    };
  }

  return { isEditIntent: false, editPrompt: '' };
}

