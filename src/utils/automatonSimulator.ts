export type AutomatonMode = 'turing' | 'automaton';
export type TapeDirection = 'L' | 'R' | 'S';
export type SimulationStatus = 'ready' | 'running' | 'accepted' | 'rejected' | 'step_limit';

export interface AutomatonStateNode {
  id: string;
  label: string;
  isAccept: boolean;
  isReject: boolean;
}

export interface AutomatonTransition {
  from: string;
  to: string;
  read: string;
  write?: string;
  dir?: TapeDirection;
  isEpsilon?: boolean;
  rawLabel: string;
}

export interface ParsedAutomaton {
  mode: AutomatonMode;
  title: string;
  startState: string;
  blankSymbol: string;
  states: Record<string, AutomatonStateNode>;
  transitions: AutomatonTransition[];
  alphabet: string[];
  sampleInputs: string[];
}

export interface SimulationSnapshot {
  mode: AutomatonMode;
  tape: string[];
  head: number;
  tapeOriginOffset: number;
  activeStates: string[];
  stepCount: number;
  status: SimulationStatus;
  lastTransition?: AutomatonTransition;
  statusNote: string;
}

const BLANK_ALIASES = new Set(['_', '□', '⊔', '␣', 'blank', 'λ']);
const EPSILON_ALIASES = new Set(['ε', 'ϵ', 'eps', 'epsilon', 'lambda', 'λ']);

function stripHtmlTags(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&rarr;|&#8594;/gi, '->')
    .replace(/&larr;|&#8592;/gi, '<-')
    .replace(/&epsilon;|&eps;|&#949;/gi, 'ε')
    .replace(/&lambda;|&#955;/gi, 'λ')
    .replace(/&square;|&sqcup;|&#9633;|&#8852;/gi, '_')
    .replace(/&amp;/gi, '&');
}

function unquote(s: string): string {
  const t = s.trim();
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function parseNodeToken(raw: string): {
  id: string;
  label: string;
  isAccept: boolean;
  isReject: boolean;
  isStartMarker: boolean;
} {
  const trimmed = raw.trim();
  if (trimmed === '[*]') {
    return {
      id: '[*]',
      label: '[*]',
      isAccept: false,
      isReject: false,
      isStartMarker: true,
    };
  }

  let id = trimmed;
  let label = trimmed;
  let hasTripleParen = false;

  const tripleMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*\(\(\(([\s\S]*)\)\)\)$/);
  const doubleMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*\(\(([\s\S]*)\)\)$/);
  const stadiumMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*\(\[([\s\S]*)\]\)$/);
  const roundMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*\(([\s\S]*)\)$/);
  const rectMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*\[([\s\S]*)\]$/);
  const diamondMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*\{([\s\S]*)\}$/);

  if (tripleMatch) {
    id = tripleMatch[1];
    label = unquote(tripleMatch[2]);
    hasTripleParen = true;
  } else if (doubleMatch) {
    id = doubleMatch[1];
    label = unquote(doubleMatch[2]);
  } else if (stadiumMatch) {
    id = stadiumMatch[1];
    label = unquote(stadiumMatch[2]);
  } else if (roundMatch) {
    id = roundMatch[1];
    label = unquote(roundMatch[2]);
  } else if (rectMatch) {
    id = rectMatch[1];
    label = unquote(rectMatch[2]);
  } else if (diamondMatch) {
    id = diamondMatch[1];
    label = unquote(diamondMatch[2]);
  }

  const cleanLabel = stripHtmlTags(label).trim();
  const isStartMarker =
    /^(?:start|init|initial|begin|entry|_start_)$/i.test(id) &&
    (cleanLabel === '' || /^(?:start|init|begin)$/i.test(cleanLabel));

  const combined = `${id} ${cleanLabel}`.toLowerCase();
  const isReject = /\b(reject|rej|q_rej|q_reject|trap|dead)\b/.test(combined);
  const isAccept =
    !isReject &&
    (hasTripleParen ||
      /\b(acc|accept|accepting|accepted|halt|final|qf|q_acc|q_accept|yes)\b/.test(combined));

  return {
    id,
    label: cleanLabel || id,
    isAccept,
    isReject,
    isStartMarker,
  };
}

function normalizeDirection(rawDir: string): TapeDirection | null {
  const d = rawDir.trim().toUpperCase();
  if (d === 'L' || d === 'LEFT') return 'L';
  if (d === 'R' || d === 'RIGHT') return 'R';
  if (d === 'S' || d === 'STAY' || d === 'H' || d === 'HALT' || d === 'N' || d === 'NONE') {
    return 'S';
  }
  return null;
}

function parseTransitionRules(
  from: string,
  to: string,
  rawEdgeLabel: string
): AutomatonTransition[] {
  const cleaned = stripHtmlTags(unquote(rawEdgeLabel)).trim();
  if (!cleaned) {
    return [{ from, to, read: '', isEpsilon: true, rawLabel: '' }];
  }

  // Split multi-rule labels separated by newlines or semicolons
  const chunks = cleaned
    .split(/\n|;/)
    .map((c) => c.trim())
    .filter(Boolean);

  const results: AutomatonTransition[] = [];

  for (const chunk of chunks) {
    // Format A: "read -> write, dir" or "read => write, dir" or "read -> write / dir" or "read : write, dir"
    const arrowMatch = chunk.match(
      /^([^\s,;]+(?:\s+[^\s,;]+)?)\s*(?:->|→|=>|⟶|:)\s*([^\s,;/]+)\s*[,;/]\s*([A-Za-z]+)$/
    );
    if (arrowMatch) {
      const dir = normalizeDirection(arrowMatch[3]);
      if (dir) {
        results.push({
          from,
          to,
          read: unquote(arrowMatch[1]),
          write: unquote(arrowMatch[2]),
          dir,
          rawLabel: chunk,
        });
        continue;
      }
    }

    // Format B: "read / write, dir" or "read/write/dir"
    const slashMatch = chunk.match(
      /^([^\s,;/]+)\s*\/\s*([^\s,;/]+)\s*[,;/]\s*([A-Za-z]+)$/
    );
    if (slashMatch) {
      const dir = normalizeDirection(slashMatch[3]);
      if (dir) {
        results.push({
          from,
          to,
          read: unquote(slashMatch[1]),
          write: unquote(slashMatch[2]),
          dir,
          rawLabel: chunk,
        });
        continue;
      }
    }

    // Format C: "(read, write, dir)" or "read, write, dir"
    const strippedParens = chunk.replace(/^\((.*)\)$/, '$1').trim();
    const commaParts = strippedParens.split(/\s*,\s*/);
    if (commaParts.length === 3) {
      const dir = normalizeDirection(commaParts[2]);
      if (dir) {
        results.push({
          from,
          to,
          read: unquote(commaParts[0]),
          write: unquote(commaParts[1]),
          dir,
          rawLabel: chunk,
        });
        continue;
      }
    }

    // Format C2: 2-part Turing shorthand "read, dir" (keep symbol unchanged, e.g. "a, R", "X, L", "_, S")
    if (commaParts.length === 2) {
      const dir = normalizeDirection(commaParts[1]);
      const sym = unquote(commaParts[0]);
      if (dir && sym && !normalizeDirection(sym)) {
        results.push({
          from,
          to,
          read: sym,
          write: sym,
          dir,
          rawLabel: chunk,
        });
        continue;
      }
    }

    // Format C3: Arrow shorthand without write "read -> dir" (e.g. "a -> R")
    const shortArrowMatch = strippedParens.match(/^([^\s,;]+)\s*(?:->|→|=>|⟶)\s*([A-Za-z]+)$/);
    if (shortArrowMatch) {
      const dir = normalizeDirection(shortArrowMatch[2]);
      const sym = unquote(shortArrowMatch[1]);
      if (dir && sym) {
        results.push({
          from,
          to,
          read: sym,
          write: sym,
          dir,
          rawLabel: chunk,
        });
        continue;
      }
    }

    // Format D: DFA / NFA symbols: "0", "0, 1", "a | b", "ε"
    const symbols = chunk
      .split(/\s*[,|]\s*/)
      .map((s) => unquote(s))
      .filter(Boolean);

    if (symbols.length > 0) {
      for (const sym of symbols) {
        const isEps = EPSILON_ALIASES.has(sym.toLowerCase());
        results.push({
          from,
          to,
          read: sym,
          isEpsilon: isEps,
          rawLabel: chunk,
        });
      }
    }
  }

  return results;
}

function isBlankToken(token: string, usesUppercaseBAsBlank: boolean): boolean {
  const t = token.trim();
  if (!t) return true;
  if (BLANK_ALIASES.has(t.toLowerCase())) return true;
  if (usesUppercaseBAsBlank && t === 'B') return true;
  return false;
}

function deriveSampleInputs(
  mode: AutomatonMode,
  title: string,
  mermaidCode: string,
  alphabet: string[]
): string[] {
  const combined = `${title} ${mermaidCode}`.toLowerCase();
  if (
    (combined.includes('0^n') && combined.includes('1^n')) ||
    (combined.includes('0n1n') || (alphabet.includes('0') && alphabet.includes('1') && (combined.includes('equal') || combined.includes('balance'))))
  ) {
    return ['0011', '01', '001'];
  }
  if (combined.includes('a^n') && combined.includes('b^n') && combined.includes('c^n')) {
    return ['aabbcc', 'abc', 'aabbc'];
  }
  if (combined.includes('a^n') && combined.includes('b^n')) {
    return ['aabb', 'ab', 'aab'];
  }
  if (combined.includes('palindrome')) {
    return alphabet.includes('0') ? ['1001', '101', '110'] : ['abba', 'aba', 'aab'];
  }
  if (/\bww\b|\{ww/.test(combined)) {
    return alphabet.includes('0') ? ['0101', '00', '010'] : ['abab', 'aa', 'aba'];
  }
  if (combined.includes('increment') || combined.includes('binary add')) {
    return ['1011', '111', '100'];
  }
  if (combined.includes('complement')) {
    return ['1010', '0011'];
  }

  const cleanSymbols = alphabet.filter((s) => s.length === 1);
  if (cleanSymbols.length >= 2) {
    const a = cleanSymbols[0];
    const b = cleanSymbols[1];
    return [
      mode === 'turing' ? `${a}${a}${b}${b}` : `${a}${b}${a}${b}`,
      `${a}${b}`,
      `${a}${a}${a}`,
    ];
  }
  if (cleanSymbols.length === 1) {
    const a = cleanSymbols[0];
    return [`${a}${a}`, `${a}${a}${a}`, a];
  }
  return ['0011', '0101'];
}

export function parseMermaidAutomaton(
  mermaidCode: string,
  title = ''
): ParsedAutomaton | null {
  const raw = (mermaidCode || '').trim();
  if (!raw) return null;

  const isStateDiagram = /^\s*stateDiagram(?:-v2)?\b/i.test(raw);
  const isFlowchart = /^\s*(?:flowchart|graph)\s+(?:LR|RL|TD|TB|BT)\b/i.test(raw);
  if (!isStateDiagram && !isFlowchart) {
    return null;
  }

  const states: Record<string, AutomatonStateNode> = {};
  const transitions: AutomatonTransition[] = [];
  let explicitStartState = '';
  let firstDeclaredState = '';

  const upsertState = (info: ReturnType<typeof parseNodeToken>) => {
    if (info.isStartMarker) return;
    if (!firstDeclaredState) firstDeclaredState = info.id;
    const existing = states[info.id];
    if (!existing) {
      states[info.id] = {
        id: info.id,
        label: info.label,
        isAccept: info.isAccept,
        isReject: info.isReject,
      };
    } else {
      if (info.label && info.label !== info.id) existing.label = info.label;
      if (info.isAccept) existing.isAccept = true;
      if (info.isReject) existing.isReject = true;
    }
  };

  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !l.startsWith('%%') &&
        !/^(?:flowchart|graph|stateDiagram(?:-v2)?|direction|classDef|linkStyle|subgraph|end)\b/i.test(
          l
        )
    );

  // Node pattern supports id, id((lbl)), id(((lbl))), id[lbl], id([lbl]), id{lbl}, [*]
  const NODE_RE =
    '(?:\\[\\*\\]|[A-Za-z0-9_.-]+(?:\\(\\(\\([^)]*\\)\\)\\)|\\(\\([^)]*\\)\\)|\\(\\[[^\\]]*\\]\\)|\\([^)]*\\)|\\[[^\\]]*\\]|\\{[^}]*\\})?)';

  for (const line of lines) {
    if (/^style\s+/i.test(line)) {
      const styleAccMatch = line.match(/^style\s+([A-Za-z0-9_.-]+)\s+.*stroke-width/i);
      if (styleAccMatch && states[styleAccMatch[1]] && /double|green|emerald|#10b981/i.test(line)) {
        states[styleAccMatch[1]].isAccept = true;
      }
      continue;
    }
    if (/^class\s+/i.test(line)) {
      const classMatch = line.match(/^class\s+([A-Za-z0-9_.,-]+)\s+accept/i);
      if (classMatch) {
        for (const id of classMatch[1].split(',').map((s) => s.trim())) {
          if (states[id]) states[id].isAccept = true;
        }
      }
      continue;
    }

    // stateDiagram-v2 alias declaration: state "Accept" as q_acc
    if (isStateDiagram) {
      const stateAliasMatch = line.match(/^state\s+"([^"]+)"\s+as\s+([A-Za-z0-9_.-]+)$/i);
      if (stateAliasMatch) {
        upsertState(parseNodeToken(`${stateAliasMatch[2]}("${stateAliasMatch[1]}")`));
        continue;
      }
    }

    // stateDiagram-v2 transition: A --> B : label
    const stateDiagEdge = line.match(
      new RegExp(`^(${NODE_RE})\\s*-->\\s*(${NODE_RE})\\s*(?::\\s*(.+))?$`)
    );
    if (isStateDiagram && stateDiagEdge) {
      const fromInfo = parseNodeToken(stateDiagEdge[1]);
      const toInfo = parseNodeToken(stateDiagEdge[2]);
      const label = (stateDiagEdge[3] || '').trim();
      if (fromInfo.isStartMarker) {
        upsertState(toInfo);
        if (!explicitStartState) explicitStartState = toInfo.id;
      } else if (toInfo.id === '[*]') {
        upsertState(fromInfo);
        states[fromInfo.id].isAccept = true;
      } else {
        upsertState(fromInfo);
        upsertState(toInfo);
        transitions.push(...parseTransitionRules(fromInfo.id, toInfo.id, label));
      }
      continue;
    }

    // Flowchart edge style 1: A -->|label| B (or -.-> or ==>)
    const pipeEdge = line.match(
      new RegExp(
        `^(${NODE_RE})\\s*(?:-->|-.->|==>)\\s*\\|([\\s\\S]+?)\\|\\s*(${NODE_RE})\\s*;?$`
      )
    );
    if (pipeEdge) {
      const fromInfo = parseNodeToken(pipeEdge[1]);
      const toInfo = parseNodeToken(pipeEdge[3]);
      if (fromInfo.isStartMarker) {
        upsertState(toInfo);
        if (!explicitStartState) explicitStartState = toInfo.id;
      } else {
        upsertState(fromInfo);
        upsertState(toInfo);
        transitions.push(...parseTransitionRules(fromInfo.id, toInfo.id, pipeEdge[2]));
      }
      continue;
    }

    // Flowchart edge style 2: A -- "label" --> B  or  A -- label --> B
    const dashEdge = line.match(
      new RegExp(`^(${NODE_RE})\\s*--\\s+([\\s\\S]+?)\\s+(?:-->|->)\\s*(${NODE_RE})\\s*;?$`)
    );
    if (dashEdge) {
      const fromInfo = parseNodeToken(dashEdge[1]);
      const toInfo = parseNodeToken(dashEdge[3]);
      if (fromInfo.isStartMarker) {
        upsertState(toInfo);
        if (!explicitStartState) explicitStartState = toInfo.id;
      } else {
        upsertState(fromInfo);
        upsertState(toInfo);
        transitions.push(...parseTransitionRules(fromInfo.id, toInfo.id, dashEdge[2]));
      }
      continue;
    }

    // Flowchart unlabeled edge: start(( )) --> q0((q0))
    const plainEdge = line.match(
      new RegExp(`^(${NODE_RE})\\s*(?:-->|-.->|==>)\\s*(${NODE_RE})\\s*;?$`)
    );
    if (plainEdge) {
      const fromInfo = parseNodeToken(plainEdge[1]);
      const toInfo = parseNodeToken(plainEdge[2]);
      if (fromInfo.isStartMarker) {
        upsertState(toInfo);
        if (!explicitStartState) explicitStartState = toInfo.id;
      } else if (toInfo.id === '[*]') {
        upsertState(fromInfo);
        states[fromInfo.id].isAccept = true;
      } else {
        upsertState(fromInfo);
        upsertState(toInfo);
        transitions.push({
          from: fromInfo.id,
          to: toInfo.id,
          read: '',
          isEpsilon: true,
          rawLabel: 'ε',
        });
      }
      continue;
    }

    // Standalone node declaration
    const soloNode = line.match(new RegExp(`^(${NODE_RE})\\s*;?$`));
    if (soloNode) {
      const info = parseNodeToken(soloNode[1]);
      upsertState(info);
    }
  }

  const stateList = Object.values(states);
  if (stateList.length < 2 || transitions.length === 0) {
    return null;
  }

  const hasTuringRules = transitions.some((tr) => Boolean(tr.dir));
  const titleLower = (title || '').toLowerCase();
  const hasAutomatonSignals =
    hasTuringRules ||
    isStateDiagram ||
    /\b(turing|dfa|nfa|automaton|automata|state machine|state diagram|finite state|fsm)\b/i.test(
      titleLower
    ) ||
    (stateList.some((s) => /^q[0-9_a-z]*$/i.test(s.id) || s.isAccept) &&
      transitions.every((tr) => tr.read.length <= 6));

  if (!hasAutomatonSignals) {
    return null;
  }

  const mode: AutomatonMode = hasTuringRules ? 'turing' : 'automaton';
  const startState = explicitStartState || (states['q0'] ? 'q0' : firstDeclaredState);
  if (!startState) return null;

  // Detect blank symbol convention for Turing Machines
  let blankSymbol = '_';
  const readWrites = transitions.flatMap((t) => [t.read, t.write || '']);
  if (readWrites.includes('□')) blankSymbol = '□';
  else if (readWrites.includes('⊔')) blankSymbol = '⊔';
  else if (readWrites.includes('_')) blankSymbol = '_';
  else if (readWrites.includes('B') && !readWrites.includes('A')) blankSymbol = 'B';

  const usesUppercaseBAsBlank = blankSymbol === 'B';
  const rawAlphabetSet = new Set<string>();
  const startOutgoingReads = new Set<string>();
  const writtenMarkerSet = new Set<string>();

  for (const tr of transitions) {
    if (
      tr.read &&
      !tr.isEpsilon &&
      !isBlankToken(tr.read, usesUppercaseBAsBlank) &&
      tr.read.length === 1
    ) {
      rawAlphabetSet.add(tr.read);
      if (tr.from === startState) {
        startOutgoingReads.add(tr.read);
      }
    }
    if (
      tr.write &&
      tr.write.length === 1 &&
      !isBlankToken(tr.write, usesUppercaseBAsBlank) &&
      tr.write !== tr.read
    ) {
      writtenMarkerSet.add(tr.write);
    }
  }

  let alphabet = Array.from(rawAlphabetSet);
  if (mode === 'turing') {
    const hasLowerOrDigit = alphabet.some((s) => /^[a-z0-9]$/.test(s));
    if (hasLowerOrDigit) {
      // Exclude uppercase tape work markers like X, Y, Z, M when lowercase/digit input symbols exist
      const filtered = alphabet.filter(
        (s) => /^[a-z0-9]$/.test(s) || (!writtenMarkerSet.has(s) && startOutgoingReads.has(s))
      );
      if (filtered.length > 0) {
        alphabet = filtered;
      }
    }
  }

  return {
    mode,
    title: title || (mode === 'turing' ? 'Turing Machine Simulator' : 'Automaton Simulator'),
    startState,
    blankSymbol,
    states,
    transitions,
    alphabet,
    sampleInputs: deriveSampleInputs(mode, title, raw, alphabet),
  };
}

function getEpsilonClosure(
  machine: ParsedAutomaton,
  seedStates: string[]
): string[] {
  const visited = new Set<string>();
  const stack = [...seedStates];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const tr of machine.transitions) {
      if (tr.from === cur && tr.isEpsilon && !visited.has(tr.to)) {
        stack.push(tr.to);
      }
    }
  }
  return Array.from(visited);
}

export function createInitialSimulation(
  machine: ParsedAutomaton,
  inputString: string
): SimulationSnapshot {
  const cleanInput = inputString ?? '';
  if (machine.mode === 'turing') {
    const tape = cleanInput.length > 0 ? cleanInput.split('') : [machine.blankSymbol];
    const startNode = machine.states[machine.startState];
    return {
      mode: 'turing',
      tape,
      head: 0,
      tapeOriginOffset: 0,
      activeStates: [machine.startState],
      stepCount: 0,
      status: startNode?.isAccept
        ? 'accepted'
        : startNode?.isReject
          ? 'rejected'
          : 'ready',
      statusNote: `Ready at ${startNode?.label || machine.startState}`,
    };
  }

  const tape = cleanInput.split('');
  const initialStates = getEpsilonClosure(machine, [machine.startState]);
  const initialAccepted =
    tape.length === 0 && initialStates.some((id) => machine.states[id]?.isAccept);

  return {
    mode: 'automaton',
    tape,
    head: 0,
    tapeOriginOffset: 0,
    activeStates: initialStates,
    stepCount: 0,
    status: initialAccepted ? 'accepted' : 'ready',
    statusNote:
      tape.length === 0
        ? initialAccepted
          ? 'Empty input accepted'
          : 'Ready (empty input)'
        : `Ready at ${initialStates.map((s) => machine.states[s]?.label || s).join(', ')}`,
  };
}

export function stepSimulation(
  machine: ParsedAutomaton,
  snapshot: SimulationSnapshot,
  maxSteps = 400
): SimulationSnapshot {
  if (
    snapshot.status === 'accepted' ||
    snapshot.status === 'rejected' ||
    snapshot.status === 'step_limit'
  ) {
    return snapshot;
  }

  if (snapshot.stepCount >= maxSteps) {
    return {
      ...snapshot,
      status: 'step_limit',
      statusNote: `Stopped after ${maxSteps} steps (possible infinite loop)`,
    };
  }

  if (machine.mode === 'turing') {
    const curStateId = snapshot.activeStates[0] || machine.startState;
    const tape = [...snapshot.tape];
    const head = snapshot.head;
    const cellSymbol = tape[head] ?? machine.blankSymbol;
    const usesUppercaseBAsBlank = machine.blankSymbol === 'B';
    const cellIsBlank = isBlankToken(cellSymbol, usesUppercaseBAsBlank);

    const outgoing = machine.transitions.filter((tr) => tr.from === curStateId);
    const match =
      outgoing.find((tr) =>
        cellIsBlank
          ? isBlankToken(tr.read, usesUppercaseBAsBlank)
          : tr.read === cellSymbol
      ) || outgoing.find((tr) => tr.read === '*');

    if (!match) {
      const stateInfo = machine.states[curStateId];
      if (stateInfo?.isAccept) {
        return {
          ...snapshot,
          status: 'accepted',
          statusNote: `Accepted in state ${stateInfo.label}`,
        };
      }
      return {
        ...snapshot,
        status: 'rejected',
        statusNote: `Halted & rejected: no rule for '${cellSymbol}' in ${stateInfo?.label || curStateId}`,
      };
    }

    const writeSym =
      match.write && isBlankToken(match.write, usesUppercaseBAsBlank)
        ? machine.blankSymbol
        : match.write ?? cellSymbol;
    tape[head] = writeSym;

    let nextHead = head;
    let nextOffset = snapshot.tapeOriginOffset;
    if (match.dir === 'R') {
      nextHead += 1;
      if (nextHead >= tape.length) {
        tape.push(machine.blankSymbol);
      }
    } else if (match.dir === 'L') {
      nextHead -= 1;
      if (nextHead < 0) {
        tape.unshift(machine.blankSymbol);
        nextHead = 0;
        nextOffset += 1;
      }
    }

    const nextNode = machine.states[match.to];
    const nextStep = snapshot.stepCount + 1;
    const nextStatus: SimulationStatus = nextNode?.isAccept
      ? 'accepted'
      : nextNode?.isReject
        ? 'rejected'
        : 'running';

    return {
      mode: 'turing',
      tape,
      head: nextHead,
      tapeOriginOffset: nextOffset,
      activeStates: [match.to],
      stepCount: nextStep,
      status: nextStatus,
      lastTransition: match,
      statusNote:
        nextStatus === 'accepted'
          ? `Accepted in ${nextNode?.label || match.to} (${nextStep} steps)`
          : nextStatus === 'rejected'
            ? `Rejected in ${nextNode?.label || match.to}`
            : `${machine.states[curStateId]?.label || curStateId} → ${nextNode?.label || match.to} (${match.read} → ${writeSym}, ${match.dir || 'S'})`,
    };
  }

  // DFA / NFA step
  const { tape, head, activeStates } = snapshot;
  if (head >= tape.length) {
    const anyAccept = activeStates.some((id) => machine.states[id]?.isAccept);
    return {
      ...snapshot,
      status: anyAccept ? 'accepted' : 'rejected',
      statusNote: anyAccept
        ? `Input accepted in ${activeStates.filter((id) => machine.states[id]?.isAccept).map((id) => machine.states[id]?.label || id).join(', ')}`
        : `Input rejected in ${activeStates.map((id) => machine.states[id]?.label || id).join(', ') || 'dead state'}`,
    };
  }

  const ch = tape[head];
  const matchedTransitions: AutomatonTransition[] = [];
  const nextDirect = new Set<string>();

  for (const stateId of activeStates) {
    for (const tr of machine.transitions) {
      if (tr.from === stateId && !tr.isEpsilon && (tr.read === ch || tr.read === '*')) {
        nextDirect.add(tr.to);
        matchedTransitions.push(tr);
      }
    }
  }

  const nextActive = getEpsilonClosure(machine, Array.from(nextDirect));
  const nextHead = head + 1;
  const nextStep = snapshot.stepCount + 1;

  if (nextActive.length === 0) {
    return {
      mode: 'automaton',
      tape,
      head: nextHead,
      tapeOriginOffset: snapshot.tapeOriginOffset,
      activeStates: [],
      stepCount: nextStep,
      status: 'rejected',
      statusNote: `Rejected: no transition on '${ch}'`,
    };
  }

  if (nextHead >= tape.length) {
    const anyAccept = nextActive.some((id) => machine.states[id]?.isAccept);
    return {
      mode: 'automaton',
      tape,
      head: nextHead,
      tapeOriginOffset: snapshot.tapeOriginOffset,
      activeStates: nextActive,
      stepCount: nextStep,
      status: anyAccept ? 'accepted' : 'rejected',
      lastTransition: matchedTransitions[0],
      statusNote: anyAccept
        ? `Accepted in ${nextActive.filter((id) => machine.states[id]?.isAccept).map((id) => machine.states[id]?.label || id).join(', ')}`
        : `Rejected in ${nextActive.map((id) => machine.states[id]?.label || id).join(', ')}`,
    };
  }

  return {
    mode: 'automaton',
    tape,
    head: nextHead,
    tapeOriginOffset: snapshot.tapeOriginOffset,
    activeStates: nextActive,
    stepCount: nextStep,
    status: 'running',
    lastTransition: matchedTransitions[0],
    statusNote: `Read '${ch}' → ${nextActive.map((id) => machine.states[id]?.label || id).join(', ')}`,
  };
}
