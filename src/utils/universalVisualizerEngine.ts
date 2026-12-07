import type {
  VisualizerFrame,
  VisualizerGraphEdge,
  VisualizerGraphNode,
  VisualizerMode,
  VisualizerSpec,
} from '../types.ts';

function clampArrayLength<T>(arr: T[], max = 14): T[] {
  return arr.slice(0, max);
}

function parseNumberList(raw: string, fallback: number[]): number[] {
  const nums = (raw || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n));
  return nums.length >= 2 ? clampArrayLength(nums, 14) : fallback;
}

function parseArrayAndTarget(
  raw: string,
  fallbackArr: number[],
  fallbackTarget: number
): { arr: number[]; target: number } {
  const cleaned = (raw || '').trim();
  if (!cleaned) return { arr: fallbackArr, target: fallbackTarget };

  const targetMatch = cleaned.match(/target\s*=\s*(-?\d+(?:\.\d+)?)/i);
  const pipeParts = cleaned.split('|');

  if (pipeParts.length >= 2) {
    const arr = parseNumberList(pipeParts[0], fallbackArr);
    const targetToken = pipeParts[1].replace(/[^0-9.-]/g, '').trim();
    const t = targetToken.length > 0 ? Number(targetToken) : NaN;
    return {
      arr,
      target: Number.isFinite(t) ? t : fallbackTarget,
    };
  }

  if (targetMatch) {
    const t = Number(targetMatch[1]);
    const rest = cleaned.replace(targetMatch[0], '');
    const arr = parseNumberList(rest, fallbackArr);
    return { arr, target: Number.isFinite(t) ? t : fallbackTarget };
  }

  const arr = parseNumberList(cleaned, fallbackArr);
  return { arr, target: arr[Math.floor(arr.length / 2)] ?? fallbackTarget };
}

/**
 * Automatically assigns clean 2D layout coordinates (0..1000 x 0..520 SVG space)
 * to graph/tree nodes that omit x/y so arbitrary LLM-generated graphs never stack at (0,0).
 */
export function layoutGraphNodes(
  nodes: VisualizerGraphNode[],
  edges: VisualizerGraphEdge[]
): VisualizerGraphNode[] {
  if (!nodes || nodes.length === 0) return [];
  const allHaveCoords = nodes.every(
    (n) => typeof n.x === 'number' && Number.isFinite(n.x) && typeof n.y === 'number' && Number.isFinite(n.y)
  );
  if (allHaveCoords) return nodes;

  // Build adjacency for BFS layering from the first node
  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const n of nodes) {
    adj.set(n.id, []);
    inDegree.set(n.id, 0);
  }
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
    if (!e.directed) {
      adj.get(e.to)?.push(e.from);
    }
  }

  const root = nodes.find((n) => (inDegree.get(n.id) || 0) === 0) || nodes[0];
  const levelMap = new Map<string, number>();
  const q: string[] = [root.id];
  levelMap.set(root.id, 0);

  while (q.length > 0) {
    const curr = q.shift()!;
    const lvl = levelMap.get(curr) ?? 0;
    for (const next of adj.get(curr) || []) {
      if (!levelMap.has(next)) {
        levelMap.set(next, lvl + 1);
        q.push(next);
      }
    }
  }
  for (const n of nodes) {
    if (!levelMap.has(n.id)) {
      levelMap.set(n.id, 1);
    }
  }

  const byLevel = new Map<number, VisualizerGraphNode[]>();
  let maxLvl = 0;
  for (const n of nodes) {
    const lvl = levelMap.get(n.id) ?? 0;
    if (lvl > maxLvl) maxLvl = lvl;
    const list = byLevel.get(lvl) || [];
    list.push(n);
    byLevel.set(lvl, list);
  }

  const width = 920;
  const height = 460;
  const padX = 90;
  const padY = 65;

  // If flat single level or circular cycle, arrange in an airy circle
  if (maxLvl === 0 || (byLevel.size <= 2 && nodes.length >= 5)) {
    const cx = width / 2;
    const cy = height / 2;
    const rx = 310;
    const ry = 165;
    return nodes.map((n, i) => {
      const angle = (2 * Math.PI * i) / nodes.length - Math.PI / 2;
      return {
        ...n,
        x: typeof n.x === 'number' ? n.x : Math.round(cx + rx * Math.cos(angle)),
        y: typeof n.y === 'number' ? n.y : Math.round(cy + ry * Math.sin(angle)),
      };
    });
  }

  const positioned = new Map<string, { x: number; y: number }>();
  for (let lvl = 0; lvl <= maxLvl; lvl++) {
    const row = byLevel.get(lvl) || [];
    const y =
      maxLvl === 0
        ? height / 2
        : padY + (lvl / maxLvl) * (height - padY * 2);
    row.forEach((node, idx) => {
      const x =
        row.length === 1
          ? width / 2
          : padX + (idx / (row.length - 1)) * (width - padX * 2);
      positioned.set(node.id, { x: Math.round(x), y: Math.round(y) });
    });
  }

  return nodes.map((n) => {
    const p = positioned.get(n.id);
    return {
      ...n,
      x: typeof n.x === 'number' ? n.x : p?.x ?? 460,
      y: typeof n.y === 'number' ? n.y : p?.y ?? 230,
    };
  });
}

function normalizePseudocode(raw: unknown): string[] | undefined {
  if (Array.isArray(raw)) {
    const lines = raw.map((item) => String(item ?? '')).filter((l) => l.length > 0);
    return lines.length > 0 ? lines : undefined;
  }
  if (typeof raw === 'string') {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    return lines.length > 0 ? lines : undefined;
  }
  return undefined;
}

function normalizeCoordPairList(raw: unknown): Array<[number, number]> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pairs: Array<[number, number]> = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      const r = Number(item[0]);
      const c = Number(item[1]);
      if (Number.isFinite(r) && Number.isFinite(c)) {
        pairs.push([r, c]);
      }
    }
  }
  return pairs;
}

export function normalizeVisualizerSpec(spec: VisualizerSpec): VisualizerSpec {
  const validModes: VisualizerMode[] = [
    'array',
    'graph',
    'stack_queue',
    'matrix',
    'timeline',
    'canvas',
  ];
  const safeSpec: Partial<VisualizerSpec> = spec && typeof spec === 'object' ? spec : {};
  const mode: VisualizerMode = validModes.includes(safeSpec.mode as VisualizerMode)
    ? (safeSpec.mode as VisualizerMode)
    : 'array';
  const rawFrames = Array.isArray(safeSpec.frames) ? safeSpec.frames : [];

  const normalizedFrames: VisualizerFrame[] = rawFrames
    .filter((f) => f && typeof f === 'object')
    .map((f, idx) => {
      const rawEdges = Array.isArray(f.edges)
        ? f.edges
            .filter((e) => e && typeof e === 'object')
            .map((e) => ({
              ...e,
              from: String(e.from ?? ''),
              to: String(e.to ?? ''),
            }))
        : undefined;

      const rawNodes = Array.isArray(f.nodes)
        ? f.nodes
            .filter((n) => n && typeof n === 'object')
            .map((n, nIdx) => ({
              ...n,
              id: String(n.id ?? `n${nIdx}`),
              label: String(n.label ?? n.id ?? `N${nIdx}`),
            }))
        : undefined;

      const rawContainers = Array.isArray(f.containers)
        ? f.containers
            .filter((c) => c && typeof c === 'object')
            .map((c) => ({
              ...c,
              name: String(c.name ?? 'Container'),
              kind: c.kind === 'queue' || c.kind === 'list' ? c.kind : ('stack' as const),
              items: Array.isArray(c.items)
                ? c.items.map((it) =>
                    it && typeof it === 'object' && 'value' in it
                      ? it
                      : { value: String(it ?? '') }
                  )
                : [],
            }))
        : undefined;

      const rawLanes = Array.isArray(f.lanes)
        ? f.lanes
            .filter((l) => l && typeof l === 'object')
            .map((l, lIdx) => ({
              ...l,
              name: String(l.name ?? `P${lIdx + 1}`),
              segments: Array.isArray(l.segments) ? l.segments : [],
            }))
        : undefined;

      const rawGrid = Array.isArray(f.grid)
        ? f.grid.map((row) => (Array.isArray(row) ? row : [row]))
        : undefined;

      const rawFrontier = Array.isArray(f.frontier)
        ? f.frontier.map((x) => String(x))
        : typeof f.frontier === 'string'
          ? [f.frontier]
          : undefined;

      const rawVariables =
        f.variables && typeof f.variables === 'object' && !Array.isArray(f.variables)
          ? f.variables
          : undefined;

      const frame: VisualizerFrame = {
        ...f,
        stepIndex: idx + 1,
        explanation: typeof f.explanation === 'string' && f.explanation.trim() ? f.explanation : `Step ${idx + 1}`,
        array: Array.isArray(f.array) ? f.array : undefined,
        activeIndices: Array.isArray(f.activeIndices) ? f.activeIndices : undefined,
        swapIndices: Array.isArray(f.swapIndices) ? f.swapIndices : undefined,
        sortedIndices: Array.isArray(f.sortedIndices) ? f.sortedIndices : undefined,
        pointers: Array.isArray(f.pointers) ? f.pointers : undefined,
        nodes:
          mode === 'graph' && rawNodes
            ? layoutGraphNodes(rawNodes, rawEdges || [])
            : rawNodes,
        edges: rawEdges,
        frontier: rawFrontier,
        containers: rawContainers,
        grid: rawGrid,
        headers: Array.isArray(f.headers) ? f.headers.map(String) : undefined,
        rowLabels: Array.isArray(f.rowLabels) ? f.rowLabels.map(String) : undefined,
        dependencyCells: normalizeCoordPairList(f.dependencyCells),
        completedCells: normalizeCoordPairList(f.completedCells),
        lanes: rawLanes,
        variables: rawVariables,
      };
      return frame;
    });

  return {
    ...safeSpec,
    mode,
    title: typeof safeSpec.title === 'string' && safeSpec.title.trim() ? safeSpec.title : 'Interactive Step-by-Step Visualizer',
    pseudocode: normalizePseudocode(safeSpec.pseudocode),
    frames:
      normalizedFrames.length > 0
        ? normalizedFrames
        : [{ stepIndex: 1, title: 'Initial State', explanation: 'Ready to simulate.' }],
  };
}

// ---------- Deterministic Local Generators (for Custom Input & Guaranteed Accuracy) ----------

export function generateBubbleSortSpec(rawInput = '64, 34, 25, 12, 22, 11'): VisualizerSpec {
  const a = parseNumberList(rawInput, [64, 34, 25, 12, 22, 11]);
  const frames: VisualizerFrame[] = [];
  const sortedSet = new Set<number>();
  let comparisons = 0;
  let swaps = 0;

  frames.push({
    title: 'Initial Array',
    explanation: `Starting Bubble Sort on [${a.join(', ')}]. Larger values bubble to the right on each pass.`,
    codeLine: 1,
    variables: { pass: 0, comparisons: 0, swaps: 0 },
    array: [...a],
    sortedIndices: [],
  });

  for (let pass = 0; pass < a.length - 1; pass++) {
    let swapped = false;
    for (let j = 0; j < a.length - 1 - pass; j++) {
      comparisons++;
      frames.push({
        title: `Pass ${pass + 1}: Compare`,
        explanation: `Compare index ${j} (${a[j]}) and index ${j + 1} (${a[j + 1]}).`,
        codeLine: 3,
        variables: { pass: pass + 1, i: j, next: j + 1, comparisons, swaps },
        array: [...a],
        activeIndices: [j, j + 1],
        sortedIndices: [...sortedSet],
        pointers: [
          { index: j, label: 'j' },
          { index: j + 1, label: 'j+1' },
        ],
      });
      if (a[j] > a[j + 1]) {
        const tmp = a[j];
        a[j] = a[j + 1];
        a[j + 1] = tmp;
        swapped = true;
        swaps++;
        frames.push({
          title: `Pass ${pass + 1}: Swap`,
          explanation: `${a[j + 1]} > ${a[j]}, so swap indices ${j} and ${j + 1}.`,
          codeLine: 4,
          variables: { pass: pass + 1, i: j, next: j + 1, comparisons, swaps },
          array: [...a],
          swapIndices: [j, j + 1],
          sortedIndices: [...sortedSet],
          pointers: [
            { index: j, label: 'j' },
            { index: j + 1, label: 'j+1' },
          ],
        });
      }
    }
    sortedSet.add(a.length - 1 - pass);
    if (!swapped) {
      for (let k = 0; k < a.length; k++) sortedSet.add(k);
      frames.push({
        title: 'Early Exit — Sorted',
        explanation: `No swaps in pass ${pass + 1}. The array is already completely sorted!`,
        codeLine: 6,
        variables: { pass: pass + 1, comparisons, swaps },
        array: [...a],
        sortedIndices: [...sortedSet],
      });
      break;
    }
  }
  for (let k = 0; k < a.length; k++) sortedSet.add(k);
  if (frames[frames.length - 1].sortedIndices?.length !== a.length) {
    frames.push({
      title: 'Sorted Complete',
      explanation: `Bubble Sort finished in ${comparisons} comparisons and ${swaps} swaps.`,
      codeLine: 7,
      variables: { comparisons, swaps },
      array: [...a],
      sortedIndices: [...sortedSet],
    });
  }

  return normalizeVisualizerSpec({
    mode: 'array',
    algorithmId: 'bubble_sort',
    title: 'Bubble Sort Step-by-Step Visualizer',
    subtitle: 'Adjacent comparison & bubbling pass trace',
    inputLabel: 'Numbers (comma-separated)',
    defaultInput: a.join(', '),
    pseudocode: [
      'for pass = 0 to n - 2:',
      '  swapped = false',
      '  for j = 0 to n - 2 - pass: if a[j] > a[j+1]:',
      '    swap(a[j], a[j+1]); swapped = true',
      '  if not swapped: break',
      'return a',
    ],
    frames,
  });
}

export function generateSelectionSortSpec(rawInput = '29, 10, 14, 37, 13, 8'): VisualizerSpec {
  const a = parseNumberList(rawInput, [29, 10, 14, 37, 13, 8]);
  const frames: VisualizerFrame[] = [];
  const sorted: number[] = [];

  frames.push({
    title: 'Initial Array',
    explanation: `Selection Sort selects the minimum from the unsorted suffix and swaps it into position.`,
    codeLine: 1,
    variables: { i: 0, swaps: 0 },
    array: [...a],
  });

  let swaps = 0;
  for (let i = 0; i < a.length - 1; i++) {
    let minIdx = i;
    for (let j = i + 1; j < a.length; j++) {
      frames.push({
        title: `Scan Suffix for Minimum`,
        explanation: `Compare a[${j}] (${a[j]}) against current min a[${minIdx}] (${a[minIdx]}).`,
        codeLine: 3,
        variables: { i, minIdx, minVal: a[minIdx], j, swaps },
        array: [...a],
        activeIndices: [j, minIdx],
        sortedIndices: [...sorted],
        pointers: [
          { index: minIdx, label: 'min' },
          { index: j, label: 'j' },
        ],
      });
      if (a[j] < a[minIdx]) minIdx = j;
    }
    if (minIdx !== i) {
      [a[i], a[minIdx]] = [a[minIdx], a[i]];
      swaps++;
      frames.push({
        title: `Place Minimum at Index ${i}`,
        explanation: `Swap minimum ${a[i]} into index ${i}.`,
        codeLine: 5,
        variables: { i, minIdx, swaps },
        array: [...a],
        swapIndices: [i, minIdx],
        sortedIndices: [...sorted],
      });
    }
    sorted.push(i);
  }
  sorted.push(a.length - 1);
  frames.push({
    title: 'Sorted Complete',
    explanation: `Selection Sort finished: [${a.join(', ')}].`,
    codeLine: 6,
    variables: { swaps },
    array: [...a],
    sortedIndices: sorted,
  });

  return normalizeVisualizerSpec({
    mode: 'array',
    algorithmId: 'selection_sort',
    title: 'Selection Sort Step-by-Step Visualizer',
    subtitle: 'Minimum selection & prefix placement',
    inputLabel: 'Numbers (comma-separated)',
    defaultInput: rawInput,
    pseudocode: [
      'for i = 0 to n - 2:',
      '  minIdx = i',
      '  for j = i + 1 to n - 1: if a[j] < a[minIdx]: minIdx = j',
      '  swap(a[i], a[minIdx])',
      'return a',
    ],
    frames,
  });
}

export function generateInsertionSortSpec(rawInput = '12, 11, 13, 5, 6'): VisualizerSpec {
  const a = parseNumberList(rawInput, [12, 11, 13, 5, 6]);
  const frames: VisualizerFrame[] = [
    {
      title: 'Start Insertion Sort',
      explanation: `Index 0 (${a[0]}) starts as a trivially sorted prefix of length 1.`,
      codeLine: 1,
      variables: { i: 1 },
      array: [...a],
      sortedIndices: [0],
    },
  ];

  for (let i = 1; i < a.length; i++) {
    const key = a[i];
    let j = i - 1;
    frames.push({
      title: `Pick Key = ${key}`,
      explanation: `Insert key a[${i}] = ${key} into sorted prefix a[0..${i - 1}].`,
      codeLine: 2,
      variables: { i, key, j },
      array: [...a],
      activeIndices: [i],
      sortedIndices: Array.from({ length: i }, (_, k) => k),
      pointers: [{ index: i, label: 'key' }],
    });
    while (j >= 0 && a[j] > key) {
      a[j + 1] = a[j];
      frames.push({
        title: `Shift ${a[j]} Right`,
        explanation: `${a[j]} > ${key}, so shift ${a[j]} right to index ${j + 1}.`,
        codeLine: 4,
        variables: { i, key, j },
        array: [...a],
        swapIndices: [j, j + 1],
        sortedIndices: Array.from({ length: i }, (_, k) => k),
      });
      j--;
    }
    a[j + 1] = key;
    frames.push({
      title: `Insert ${key} at Index ${j + 1}`,
      explanation: `Placed key ${key} into its sorted position at index ${j + 1}.`,
      codeLine: 5,
      variables: { i, key, insertedAt: j + 1 },
      array: [...a],
      sortedIndices: Array.from({ length: i + 1 }, (_, k) => k),
      pointers: [{ index: j + 1, label: 'placed' }],
    });
  }

  return normalizeVisualizerSpec({
    mode: 'array',
    algorithmId: 'insertion_sort',
    title: 'Insertion Sort Step-by-Step Visualizer',
    subtitle: 'Growing sorted prefix via key shifts',
    inputLabel: 'Numbers (comma-separated)',
    defaultInput: rawInput,
    pseudocode: [
      'for i = 1 to n - 1:',
      '  key = a[i]; j = i - 1',
      '  while j >= 0 and a[j] > key:',
      '    a[j+1] = a[j]; j--',
      '  a[j+1] = key',
    ],
    frames,
  });
}

export function generateQuickSortSpec(rawInput = '10, 7, 8, 9, 1, 5'): VisualizerSpec {
  const a = parseNumberList(rawInput, [10, 7, 8, 9, 1, 5]);
  const frames: VisualizerFrame[] = [
    {
      title: 'Initial Array',
      explanation: `Quick Sort partitions around a pivot, placing smaller items left and larger items right.`,
      codeLine: 1,
      variables: { low: 0, high: a.length - 1 },
      array: [...a],
    },
  ];
  const fixed = new Set<number>();

  function qs(low: number, high: number) {
    if (low > high) return;
    if (low === high) {
      fixed.add(low);
      return;
    }
    const pivot = a[high];
    let i = low - 1;
    frames.push({
      title: `Partition [${low}..${high}]`,
      explanation: `Choose rightmost pivot a[${high}] = ${pivot}.`,
      codeLine: 2,
      variables: { low, high, pivot, i },
      array: [...a],
      activeIndices: [high],
      sortedIndices: [...fixed],
      pointers: [
        { index: low, label: 'low' },
        { index: high, label: 'pivot' },
      ],
    });
    for (let j = low; j < high; j++) {
      if (a[j] < pivot) {
        i++;
        if (i !== j) {
          [a[i], a[j]] = [a[j], a[i]];
          frames.push({
            title: `Swap < Pivot`,
            explanation: `${a[i]} < pivot (${pivot}), swap indices ${i} and ${j}.`,
            codeLine: 4,
            variables: { pivot, i, j },
            array: [...a],
            swapIndices: [i, j],
            sortedIndices: [...fixed],
          });
        }
      }
    }
    [a[i + 1], a[high]] = [a[high], a[i + 1]];
    const pIdx = i + 1;
    fixed.add(pIdx);
    frames.push({
      title: `Pivot ${pivot} Fixed at ${pIdx}`,
      explanation: `Placed pivot ${pivot} in final sorted position index ${pIdx}.`,
      codeLine: 5,
      variables: { pivotIndex: pIdx, pivot },
      array: [...a],
      sortedIndices: [...fixed],
      pointers: [{ index: pIdx, label: 'pivot' }],
    });
    qs(low, pIdx - 1);
    qs(pIdx + 1, high);
  }

  qs(0, a.length - 1);
  for (let k = 0; k < a.length; k++) fixed.add(k);
  frames.push({
    title: 'Sorted Complete',
    explanation: `Quick Sort finished: [${a.join(', ')}].`,
    codeLine: 6,
    variables: { sorted: true },
    array: [...a],
    sortedIndices: [...fixed],
  });

  return normalizeVisualizerSpec({
    mode: 'array',
    algorithmId: 'quick_sort',
    title: 'Quick Sort Step-by-Step Visualizer',
    subtitle: 'Lomuto partition & recursive divide-and-conquer',
    inputLabel: 'Numbers (comma-separated)',
    defaultInput: rawInput,
    pseudocode: [
      'quickSort(a, low, high): if low < high:',
      '  pivot = a[high]; i = low - 1',
      '  for j = low to high - 1: if a[j] < pivot:',
      '    i++; swap(a[i], a[j])',
      '  swap(a[i+1], a[high])',
      '  recurse left and right',
    ],
    frames,
  });
}

export function generateMergeSortSpec(rawInput = '38, 27, 43, 3, 9, 82, 10'): VisualizerSpec {
  const a = parseNumberList(rawInput, [38, 27, 43, 3, 9, 82, 10]);
  const frames: VisualizerFrame[] = [
    {
      title: 'Initial Array',
      explanation: `Merge Sort recursively splits the array in half and merges sorted subarrays.`,
      codeLine: 1,
      variables: { n: a.length },
      array: [...a],
    },
  ];

  function ms(l: number, r: number) {
    if (l >= r) return;
    const mid = Math.floor((l + r) / 2);
    ms(l, mid);
    ms(mid + 1, r);

    const left = a.slice(l, mid + 1);
    const right = a.slice(mid + 1, r + 1);
    let i = 0;
    let j = 0;
    let k = l;
    while (i < left.length && j < right.length) {
      if (left[i] <= right[j]) {
        a[k] = left[i++];
      } else {
        a[k] = right[j++];
      }
      k++;
    }
    while (i < left.length) a[k++] = left[i++];
    while (j < right.length) a[k++] = right[j++];

    frames.push({
      title: `Merge [${l}..${mid}] & [${mid + 1}..${r}]`,
      explanation: `Merged into sorted range [${l}..${r}]: [${a.slice(l, r + 1).join(', ')}].`,
      codeLine: 4,
      variables: { left: l, mid, right: r },
      array: [...a],
      swapIndices: Array.from({ length: r - l + 1 }, (_, x) => l + x),
    });
  }

  ms(0, a.length - 1);
  frames.push({
    title: 'Sorted Complete',
    explanation: `Merge Sort finished: [${a.join(', ')}].`,
    codeLine: 5,
    variables: { sorted: true },
    array: [...a],
    sortedIndices: a.map((_, i) => i),
  });

  return normalizeVisualizerSpec({
    mode: 'array',
    algorithmId: 'merge_sort',
    title: 'Merge Sort Step-by-Step Visualizer',
    subtitle: 'Divide halves & stable two-pointer merge',
    inputLabel: 'Numbers (comma-separated)',
    defaultInput: rawInput,
    pseudocode: [
      'mergeSort(l, r): if l >= r: return',
      'mid = (l + r) / 2',
      'mergeSort(l, mid); mergeSort(mid+1, r)',
      'merge two sorted halves into a[l..r]',
      'return a',
    ],
    frames,
  });
}

export function generateBinarySearchSpec(rawInput = '2, 5, 8, 12, 16, 23, 38, 56 | 23'): VisualizerSpec {
  const { arr, target } = parseArrayAndTarget(rawInput, [2, 5, 8, 12, 16, 23, 38, 56], 23);
  const sorted = [...arr].sort((x, y) => x - y);
  const frames: VisualizerFrame[] = [];
  let low = 0;
  let high = sorted.length - 1;
  let foundIdx = -1;

  frames.push({
    title: 'Initialize Search Bounds',
    explanation: `Searching for target = ${target} in sorted array [${sorted.join(', ')}].`,
    codeLine: 1,
    variables: { target, low, high },
    array: sorted,
    pointers: [
      { index: low, label: 'low' },
      { index: high, label: 'high' },
    ],
  });

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    frames.push({
      title: `Inspect Mid Index ${mid}`,
      explanation: `mid = floor((${low} + ${high}) / 2) = ${mid}, a[mid] = ${sorted[mid]}.`,
      codeLine: 3,
      variables: { target, low, mid, high, val: sorted[mid] },
      array: sorted,
      activeIndices: [mid],
      pointers: [
        { index: low, label: 'low' },
        { index: mid, label: 'mid' },
        { index: high, label: 'high' },
      ],
    });

    if (sorted[mid] === target) {
      foundIdx = mid;
      frames.push({
        title: `Target Found at Index ${mid}`,
        explanation: `a[${mid}] equals target ${target}. Search succeeds in O(log n)!`,
        codeLine: 4,
        variables: { target, foundIndex: mid },
        array: sorted,
        sortedIndices: [mid],
        pointers: [{ index: mid, label: 'FOUND' }],
      });
      break;
    } else if (sorted[mid] < target) {
      low = mid + 1;
      frames.push({
        title: 'Discard Left Half',
        explanation: `${sorted[mid]} < ${target}, move low to ${low}.`,
        codeLine: 5,
        variables: { target, low, high },
        array: sorted,
      });
    } else {
      high = mid - 1;
      frames.push({
        title: 'Discard Right Half',
        explanation: `${sorted[mid]} > ${target}, move high to ${high}.`,
        codeLine: 6,
        variables: { target, low, high },
        array: sorted,
      });
    }
  }

  if (foundIdx === -1) {
    frames.push({
      title: 'Target Not Found',
      explanation: `low (${low}) > high (${high}): ${target} is not in the array.`,
      codeLine: 7,
      variables: { target, result: -1 },
      array: sorted,
    });
  }

  return normalizeVisualizerSpec({
    mode: 'array',
    algorithmId: 'binary_search',
    title: 'Binary Search Step-by-Step Visualizer',
    subtitle: 'Halving search interval in O(log n) time',
    inputLabel: 'Array | Target (e.g. 2, 5, 8, 12, 23 | 23)',
    defaultInput: `${sorted.join(', ')} | ${target}`,
    pseudocode: [
      'low = 0, high = n - 1',
      'while low <= high:',
      '  mid = floor((low + high) / 2)',
      '  if a[mid] == target: return mid',
      '  else if a[mid] < target: low = mid + 1',
      '  else: high = mid - 1',
      'return -1',
    ],
    frames,
  });
}

export function generateLinearSearchSpec(rawInput = '14, 7, 22, 9, 31, 5 | 9'): VisualizerSpec {
  const { arr, target } = parseArrayAndTarget(rawInput, [14, 7, 22, 9, 31, 5], 9);
  const frames: VisualizerFrame[] = [];
  let found = false;

  for (let i = 0; i < arr.length; i++) {
    frames.push({
      title: `Check Index ${i}`,
      explanation: `Compare a[${i}] (${arr[i]}) with target (${target}).`,
      codeLine: 2,
      variables: { i, current: arr[i], target },
      array: arr,
      activeIndices: [i],
      pointers: [{ index: i, label: 'i' }],
    });
    if (arr[i] === target) {
      found = true;
      frames.push({
        title: `Found at Index ${i}`,
        explanation: `Match found! a[${i}] == ${target}.`,
        codeLine: 3,
        variables: { foundIndex: i, target },
        array: arr,
        sortedIndices: [i],
        pointers: [{ index: i, label: 'FOUND' }],
      });
      break;
    }
  }

  if (!found) {
    frames.push({
      title: 'Not Found',
      explanation: `Scanned all ${arr.length} items; ${target} was not present.`,
      codeLine: 4,
      variables: { result: -1, target },
      array: arr,
    });
  }

  return normalizeVisualizerSpec({
    mode: 'array',
    algorithmId: 'linear_search',
    title: 'Linear Search Step-by-Step Visualizer',
    subtitle: 'Sequential scan index by index',
    inputLabel: 'Array | Target',
    defaultInput: `${arr.join(', ')} | ${target}`,
    pseudocode: [
      'for i = 0 to n - 1:',
      '  if a[i] == target:',
      '    return i',
      'return -1',
    ],
    frames,
  });
}

const DEFAULT_GRAPH_ADJ: Record<string, string[]> = {
  A: ['B', 'C'],
  B: ['A', 'D', 'E'],
  C: ['A', 'F'],
  D: ['B'],
  E: ['B', 'F'],
  F: ['C', 'E'],
};

const DEFAULT_GRAPH_LAYOUT: VisualizerGraphNode[] = [
  { id: 'A', label: 'A', x: 460, y: 65 },
  { id: 'B', label: 'B', x: 250, y: 205 },
  { id: 'C', label: 'C', x: 670, y: 205 },
  { id: 'D', label: 'D', x: 140, y: 365 },
  { id: 'E', label: 'E', x: 380, y: 365 },
  { id: 'F', label: 'F', x: 670, y: 365 },
];

export function generateBfsDfsSpec(
  kind: 'bfs' | 'dfs',
  rawInput = 'A'
): VisualizerSpec {
  const start = (rawInput || 'A').trim().toUpperCase().slice(0, 1);
  const startNode = DEFAULT_GRAPH_ADJ[start] ? start : 'A';
  const frames: VisualizerFrame[] = [];
  const visited = new Set<string>();
  const frontier: string[] = [startNode];
  const order: string[] = [];

  const baseEdges: VisualizerGraphEdge[] = [
    { from: 'A', to: 'B' },
    { from: 'A', to: 'C' },
    { from: 'B', to: 'D' },
    { from: 'B', to: 'E' },
    { from: 'C', to: 'F' },
    { from: 'E', to: 'F' },
  ];

  const makeSnapshot = (
    title: string,
    explanation: string,
    activeId?: string,
    activeEdge?: [string, string],
    codeLine = 2
  ): VisualizerFrame => ({
    title,
    explanation,
    codeLine,
    variables: {
      start: startNode,
      visitedCount: visited.size,
      order: order.join(' -> ') || 'none',
    },
    frontierLabel: kind === 'bfs' ? 'Queue' : 'Stack',
    frontier: [...frontier],
    nodes: DEFAULT_GRAPH_LAYOUT.map((n) => ({
      ...n,
      state:
        n.id === activeId
          ? 'active'
          : visited.has(n.id)
            ? 'visited'
            : frontier.includes(n.id)
              ? 'frontier'
              : 'default',
    })),
    edges: baseEdges.map((e) => {
      const isActive =
        activeEdge &&
        ((e.from === activeEdge[0] && e.to === activeEdge[1]) ||
          (e.from === activeEdge[1] && e.to === activeEdge[0]));
      return {
        ...e,
        state: isActive
          ? 'active'
          : visited.has(e.from) && visited.has(e.to)
            ? 'visited'
            : 'default',
      };
    }),
  });

  frames.push(
    makeSnapshot(
      `Initialize ${kind.toUpperCase()} at ${startNode}`,
      `Place start vertex ${startNode} into the ${kind === 'bfs' ? 'FIFO Queue' : 'LIFO Stack'}.`,
      undefined,
      undefined,
      1
    )
  );

  while (frontier.length > 0) {
    const curr = kind === 'bfs' ? frontier.shift()! : frontier.pop()!;
    if (visited.has(curr)) continue;
    visited.add(curr);
    order.push(curr);

    frames.push(
      makeSnapshot(
        `Visit Vertex ${curr}`,
        `${kind === 'bfs' ? 'Dequeue' : 'Pop'} ${curr} and mark it visited. Traversal: ${order.join(' -> ')}.`,
        curr,
        undefined,
        3
      )
    );

    const neighbors = DEFAULT_GRAPH_ADJ[curr] || [];
    const orderedNeighbors = kind === 'dfs' ? [...neighbors].reverse() : neighbors;
    for (const nxt of orderedNeighbors) {
      if (!visited.has(nxt) && (kind === 'dfs' || !frontier.includes(nxt))) {
        frontier.push(nxt);
        frames.push(
          makeSnapshot(
            `Discover Neighbor ${nxt}`,
            `Edge ${curr} - ${nxt} adds unvisited ${nxt} to the ${kind === 'bfs' ? 'Queue' : 'Stack'}.`,
            curr,
            [curr, nxt],
            5
          )
        );
      }
    }
  }

  frames.push(
    makeSnapshot(
      `${kind.toUpperCase()} Complete`,
      `Full traversal order starting from ${startNode}: ${order.join(' -> ')}.`,
      undefined,
      undefined,
      6
    )
  );

  return normalizeVisualizerSpec({
    mode: 'graph',
    algorithmId: kind,
    title:
      kind === 'bfs'
        ? 'Breadth-First Search (BFS) Visualizer'
        : 'Depth-First Search (DFS) Visualizer',
    subtitle:
      kind === 'bfs'
        ? 'Level-by-level exploration with Queue'
        : 'Deep branch exploration with Stack',
    inputLabel: 'Start Vertex (A - F)',
    defaultInput: startNode,
    pseudocode:
      kind === 'bfs'
        ? [
            'queue = [start]',
            'while queue is not empty:',
            '  u = queue.dequeue(); visit(u)',
            '  for v in neighbors(u): if unvisited(v):',
            '    queue.enqueue(v)',
            'done',
          ]
        : [
            'stack = [start]',
            'while stack is not empty:',
            '  u = stack.pop(); if visited(u): continue',
            '  mark visited(u)',
            '  push neighbors(u) onto stack',
            'done',
          ],
    frames,
  });
}

export function generateDijkstraSpec(rawInput = 'A'): VisualizerSpec {
  const start = (rawInput || 'A').trim().toUpperCase().slice(0, 1);
  const weightedAdj: Record<string, Array<{ to: string; w: number }>> = {
    A: [{ to: 'B', w: 4 }, { to: 'C', w: 2 }],
    B: [{ to: 'A', w: 4 }, { to: 'D', w: 5 }, { to: 'E', w: 3 }],
    C: [{ to: 'A', w: 2 }, { to: 'B', w: 1 }, { to: 'F', w: 7 }],
    D: [{ to: 'B', w: 5 }, { to: 'F', w: 2 }],
    E: [{ to: 'B', w: 3 }, { to: 'F', w: 1 }],
    F: [{ to: 'C', w: 7 }, { to: 'D', w: 2 }, { to: 'E', w: 1 }],
  };
  const src = weightedAdj[start] ? start : 'A';
  const edges: VisualizerGraphEdge[] = [
    { from: 'A', to: 'B', weight: 4 },
    { from: 'A', to: 'C', weight: 2 },
    { from: 'B', to: 'C', weight: 1 },
    { from: 'B', to: 'D', weight: 5 },
    { from: 'B', to: 'E', weight: 3 },
    { from: 'C', to: 'F', weight: 7 },
    { from: 'D', to: 'F', weight: 2 },
    { from: 'E', to: 'F', weight: 1 },
  ];

  const dist: Record<string, number> = { A: Infinity, B: Infinity, C: Infinity, D: Infinity, E: Infinity, F: Infinity };
  dist[src] = 0;
  const finalized = new Set<string>();
  const frames: VisualizerFrame[] = [];

  const snap = (title: string, explanation: string, active?: string, activeEdge?: [string, string], line = 2): VisualizerFrame => ({
    title,
    explanation,
    codeLine: line,
    variables: Object.fromEntries(
      Object.entries(dist).map(([k, v]) => [`dist[${k}]`, v === Infinity ? '∞' : v])
    ),
    frontierLabel: 'Unsettled Min-Dist',
    frontier: Object.keys(dist)
      .filter((k) => !finalized.has(k) && dist[k] < Infinity)
      .sort((x, y) => dist[x] - dist[y])
      .map((k) => `${k}:${dist[k]}`),
    nodes: DEFAULT_GRAPH_LAYOUT.map((n) => ({
      ...n,
      badge: dist[n.id] === Infinity ? '∞' : String(dist[n.id]),
      state:
        n.id === active
          ? 'active'
          : finalized.has(n.id)
            ? 'visited'
            : dist[n.id] < Infinity
              ? 'frontier'
              : 'default',
    })),
    edges: edges.map((e) => {
      const hit =
        activeEdge &&
        ((e.from === activeEdge[0] && e.to === activeEdge[1]) ||
          (e.from === activeEdge[1] && e.to === activeEdge[0]));
      return {
        ...e,
        state: hit ? 'active' : finalized.has(e.from) && finalized.has(e.to) ? 'visited' : 'default',
      };
    }),
  });

  frames.push(snap(`Initialize Distances from ${src}`, `Set dist[${src}] = 0 and all others = ∞.`, src, undefined, 1));

  while (finalized.size < 6) {
    let u: string | null = null;
    let best = Infinity;
    for (const k of Object.keys(dist)) {
      if (!finalized.has(k) && dist[k] < best) {
        best = dist[k];
        u = k;
      }
    }
    if (!u) break;
    finalized.add(u);
    frames.push(snap(`Settle Closest Vertex ${u}`, `Pick unsettled vertex ${u} with minimum dist = ${dist[u]}.`, u, undefined, 3));

    for (const edge of weightedAdj[u]) {
      if (finalized.has(edge.to)) continue;
      const cand = dist[u] + edge.w;
      if (cand < dist[edge.to]) {
        const old = dist[edge.to] === Infinity ? '∞' : dist[edge.to];
        dist[edge.to] = cand;
        frames.push(
          snap(
            `Relax Edge ${u} -> ${edge.to}`,
            `Found shorter path to ${edge.to}: ${dist[u]} + ${edge.w} = ${cand} < ${old}.`,
            u,
            [u, edge.to],
            5
          )
        );
      }
    }
  }

  frames.push(
    snap(
      'Shortest Paths Finalized',
      `Final shortest distances from ${src}: ${Object.entries(dist).map(([k, v]) => `${k}=${v}`).join(', ')}.`,
      undefined,
      undefined,
      6
    )
  );

  return normalizeVisualizerSpec({
    mode: 'graph',
    algorithmId: 'dijkstra',
    title: "Dijkstra's Shortest Path Visualizer",
    subtitle: 'Greedy edge relaxation with priority frontier',
    inputLabel: 'Source Vertex (A - F)',
    defaultInput: src,
    pseudocode: [
      'dist[src] = 0; others = ∞',
      'while unsettled vertices remain:',
      '  u = unsettled vertex with min dist[u]',
      '  mark u settled',
      '  for (v, w) of neighbors(u): relax dist[v]',
      'return dist',
    ],
    frames,
  });
}

export function generateStackQueueSpec(
  kind: 'stack' | 'queue',
  rawInput?: string
): VisualizerSpec {
  const defaultOps =
    kind === 'stack'
      ? 'push 10, push 25, push 40, pop, push 55, pop'
      : 'enqueue A, enqueue B, enqueue C, dequeue, enqueue D, dequeue';
  const opsText = (rawInput || defaultOps).trim();
  const tokens = opsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);

  const items: string[] = [];
  const frames: VisualizerFrame[] = [
    {
      title: `Empty ${kind === 'stack' ? 'Stack' : 'Queue'}`,
      explanation: `Initialized empty ${kind} (${kind === 'stack' ? 'LIFO: Last In, First Out' : 'FIFO: First In, First Out'}).`,
      codeLine: 1,
      variables: { size: 0 },
      containers: [{ name: kind === 'stack' ? 'Stack' : 'Queue', kind, items: [] }],
    },
  ];

  for (const tok of tokens) {
    const lower = tok.toLowerCase();
    if (lower.startsWith('pop') || lower.startsWith('deq')) {
      if (items.length === 0) {
        frames.push({
          title: 'Underflow Guard',
          explanation: `Cannot ${kind === 'stack' ? 'pop' : 'dequeue'} from an empty ${kind}.`,
          codeLine: 4,
          variables: { size: 0 },
          containers: [{ name: kind === 'stack' ? 'Stack' : 'Queue', kind, items: [] }],
        });
      } else {
        const removed = kind === 'stack' ? items.pop()! : items.shift()!;
        frames.push({
          title: `${kind === 'stack' ? 'Pop' : 'Dequeue'} (${removed})`,
          explanation: `Removed ${removed} from the ${kind === 'stack' ? 'top of stack' : 'front of queue'}.`,
          codeLine: 4,
          variables: { removed, size: items.length },
          containers: [
            {
              name: kind === 'stack' ? 'Stack' : 'Queue',
              kind,
              items: items.map((v, idx) => ({
                value: v,
                highlight:
                  (kind === 'stack' && idx === items.length - 1) ||
                  (kind === 'queue' && idx === 0)
                    ? 'active'
                    : undefined,
              })),
            },
          ],
        });
      }
    } else {
      const val = tok.replace(/^(push|enqueue|enq|add)\s*/i, '').trim() || tok;
      items.push(val);
      frames.push({
        title: `${kind === 'stack' ? 'Push' : 'Enqueue'} ${val}`,
        explanation: `Inserted ${val} at the ${kind === 'stack' ? 'top' : 'rear'}. Size is now ${items.length}.`,
        codeLine: 2,
        variables: { value: val, size: items.length },
        containers: [
          {
            name: kind === 'stack' ? 'Stack' : 'Queue',
            kind,
            items: items.map((v, idx) => ({
              value: v,
              highlight: idx === items.length - 1 ? 'pushed' : undefined,
            })),
          },
        ],
      });
    }
  }

  return normalizeVisualizerSpec({
    mode: 'stack_queue',
    algorithmId: kind,
    title: kind === 'stack' ? 'Stack (LIFO) Interactive Visualizer' : 'Queue (FIFO) Interactive Visualizer',
    subtitle: kind === 'stack' ? 'Push & Pop operations at Top' : 'Enqueue at Rear & Dequeue at Front',
    inputLabel: `Operations (comma-separated)`,
    defaultInput: opsText,
    pseudocode:
      kind === 'stack'
        ? ['stack = []', 'push(x): stack.append(x)', 'peek(): return stack[-1]', 'pop(): return stack.pop()']
        : ['queue = []', 'enqueue(x): queue.append(x)', 'front(): return queue[0]', 'dequeue(): return queue.pop(0)'],
    frames,
  });
}

export function generateDpFibonacciSpec(rawInput = '6'): VisualizerSpec {
  const parsedN = parseInt((rawInput || '6').replace(/[^0-9]/g, ''), 10);
  const n = Number.isFinite(parsedN) ? Math.min(10, Math.max(2, parsedN)) : 6;
  const dp: Array<number | string> = Array(n + 1).fill('—');
  const headers = Array.from({ length: n + 1 }, (_, i) => `dp[${i}]`);
  const frames: VisualizerFrame[] = [];
  const done: Array<[number, number]> = [];

  dp[0] = 0;
  done.push([0, 0]);
  frames.push({
    title: 'Base Case dp[0] = 0',
    explanation: `Set base value dp[0] = 0.`,
    codeLine: 1,
    variables: { i: 0, n },
    headers,
    rowLabels: ['Value'],
    grid: [[...dp]],
    activeCell: [0, 0],
    completedCells: [...done],
  });

  dp[1] = 1;
  done.push([0, 1]);
  frames.push({
    title: 'Base Case dp[1] = 1',
    explanation: `Set base value dp[1] = 1.`,
    codeLine: 2,
    variables: { i: 1, n },
    headers,
    rowLabels: ['Value'],
    grid: [[...dp]],
    activeCell: [0, 1],
    completedCells: [...done],
  });

  for (let i = 2; i <= n; i++) {
    const val = (dp[i - 1] as number) + (dp[i - 2] as number);
    dp[i] = val;
    done.push([0, i]);
    frames.push({
      title: `Compute dp[${i}]`,
      explanation: `dp[${i}] = dp[${i - 1}] (${dp[i - 1]}) + dp[${i - 2}] (${dp[i - 2]}) = ${val}.`,
      codeLine: 4,
      variables: { i, 'dp[i-1]': dp[i - 1], 'dp[i-2]': dp[i - 2], 'dp[i]': val },
      headers,
      rowLabels: ['Value'],
      grid: [[...dp]],
      activeCell: [0, i],
      dependencyCells: [
        [0, i - 1],
        [0, i - 2],
      ],
      completedCells: [...done],
    });
  }

  return normalizeVisualizerSpec({
    mode: 'matrix',
    algorithmId: 'dp_fibonacci',
    title: 'Dynamic Programming: Fibonacci Table Visualizer',
    subtitle: 'Bottom-up tabulation showing state dependencies',
    inputLabel: 'Compute F(n) (2 - 10)',
    defaultInput: String(n),
    pseudocode: [
      'dp[0] = 0',
      'dp[1] = 1',
      'for i = 2 to n:',
      '  dp[i] = dp[i-1] + dp[i-2]',
      'return dp[n]',
    ],
    frames,
  });
}

export function generateKnapsackDpSpec(rawInput = '5'): VisualizerSpec {
  const parsedW = parseInt((rawInput || '5').replace(/[^0-9]/g, ''), 10);
  const W = Number.isFinite(parsedW) ? Math.min(8, Math.max(3, parsedW)) : 5;
  const items = [
    { w: 1, v: 6 },
    { w: 2, v: 10 },
    { w: 3, v: 12 },
  ];
  const n = items.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(W + 1).fill(0));
  const headers = Array.from({ length: W + 1 }, (_, cap) => `W=${cap}`);
  const rowLabels = ['0 items', ...items.map((it, idx) => `Item ${idx + 1} (w=${it.w}, v=${it.v})`)];
  const completed: Array<[number, number]> = [];
  for (let c = 0; c <= W; c++) completed.push([0, c]);

  const frames: VisualizerFrame[] = [
    {
      title: 'Initialize DP Table',
      explanation: `0 items always yield value 0 across all capacities 0..${W}.`,
      codeLine: 1,
      variables: { capacity: W, items: n },
      headers,
      rowLabels,
      grid: dp.map((r) => [...r]),
      completedCells: [...completed],
    },
  ];

  for (let i = 1; i <= n; i++) {
    const { w, v } = items[i - 1];
    for (let cap = 0; cap <= W; cap++) {
      const deps: Array<[number, number]> = [[i - 1, cap]];
      if (w <= cap) {
        deps.push([i - 1, cap - w]);
        dp[i][cap] = Math.max(dp[i - 1][cap], v + dp[i - 1][cap - w]);
      } else {
        dp[i][cap] = dp[i - 1][cap];
      }
      completed.push([i, cap]);
      frames.push({
        title: `dp[${i}][${cap}] = ${dp[i][cap]}`,
        explanation:
          w <= cap
            ? `Item ${i} fits (w=${w} <= ${cap}): max(skip=${dp[i - 1][cap]}, take=${v}+${dp[i - 1][cap - w]}) = ${dp[i][cap]}.`
            : `Item ${i} too heavy (w=${w} > ${cap}): copy above dp[${i - 1}][${cap}] = ${dp[i][cap]}.`,
        codeLine: w <= cap ? 4 : 3,
        variables: { item: i, cap, weight: w, value: v, best: dp[i][cap] },
        headers,
        rowLabels,
        grid: dp.map((r) => [...r]),
        activeCell: [i, cap],
        dependencyCells: deps,
        completedCells: [...completed],
      });
    }
  }

  return normalizeVisualizerSpec({
    mode: 'matrix',
    algorithmId: 'dp_knapsack',
    title: '0/1 Knapsack Dynamic Programming Visualizer',
    subtitle: 'Optimal substructure across item & capacity cells',
    inputLabel: 'Knapsack Capacity (3 - 8)',
    defaultInput: String(W),
    pseudocode: [
      'init dp[0..n][0..W] = 0',
      'for i = 1..n, cap = 0..W:',
      '  dp[i][cap] = dp[i-1][cap]',
      '  if w[i] <= cap: take = v[i] + dp[i-1][cap-w[i]]',
      'return dp[n][W]',
    ],
    frames,
  });
}

export function generateRecursionTreeSpec(rawInput = '4'): VisualizerSpec {
  const parsedN = parseInt((rawInput || '4').replace(/[^0-9]/g, ''), 10);
  const n = Number.isFinite(parsedN) ? Math.min(5, Math.max(2, parsedN)) : 4;

  interface RNode {
    id: string;
    label: string;
    val?: number;
    parentId?: string;
    depth: number;
  }
  const allNodes: RNode[] = [];
  const edges: VisualizerGraphEdge[] = [];
  let counter = 0;

  interface EventRec {
    nodeId: string;
    action: 'call' | 'return';
    label: string;
    val?: number;
    stack: string[];
  }
  const events: EventRec[] = [];
  const callStack: string[] = [];

  function build(k: number, depth: number, parentId?: string): number {
    const id = `n${++counter}`;
    const label = `fib(${k})`;
    allNodes.push({ id, label, parentId, depth });
    if (parentId) edges.push({ from: parentId, to: id, directed: true });

    callStack.push(label);
    events.push({ nodeId: id, action: 'call', label, stack: [...callStack] });

    let res: number;
    if (k <= 1) {
      res = k;
    } else {
      const left = build(k - 1, depth + 1, id);
      const right = build(k - 2, depth + 1, id);
      res = left + right;
    }
    const target = allNodes.find((x) => x.id === id);
    if (target) target.val = res;
    callStack.pop();
    events.push({ nodeId: id, action: 'return', label, val: res, stack: [...callStack] });
    return res;
  }

  build(n, 0);

  // Assign tree coordinates by depth + postorder horizontal spacing
  const byDepth = new Map<number, RNode[]>();
  let maxD = 0;
  for (const nd of allNodes) {
    if (nd.depth > maxD) maxD = nd.depth;
    const list = byDepth.get(nd.depth) || [];
    list.push(nd);
    byDepth.set(nd.depth, list);
  }
  const coords = new Map<string, { x: number; y: number }>();
  for (let d = 0; d <= maxD; d++) {
    const row = byDepth.get(d) || [];
    const y = 60 + (maxD === 0 ? 180 : (d / maxD) * 350);
    row.forEach((nd, i) => {
      const x = row.length === 1 ? 460 : 75 + (i / (row.length - 1)) * 770;
      coords.set(nd.id, { x: Math.round(x), y: Math.round(y) });
    });
  }

  const created = new Set<string>();
  const returned = new Map<string, number>();
  const frames: VisualizerFrame[] = [];

  for (const ev of events) {
    created.add(ev.nodeId);
    if (ev.action === 'return' && ev.val !== undefined) {
      returned.set(ev.nodeId, ev.val);
    }
    frames.push({
      title: ev.action === 'call' ? `Call ${ev.label}` : `Return ${ev.label} = ${ev.val}`,
      explanation:
        ev.action === 'call'
          ? `Push ${ev.label} onto call stack.`
          : `${ev.label} returns ${ev.val} and pops from call stack.`,
      codeLine: ev.action === 'call' ? 2 : 4,
      variables: { stackDepth: ev.stack.length, activeCall: ev.label },
      frontierLabel: 'Call Stack',
      frontier: [...ev.stack],
      nodes: allNodes
        .filter((nd) => created.has(nd.id))
        .map((nd) => {
          const p = coords.get(nd.id)!;
          return {
            id: nd.id,
            label: nd.label,
            x: p.x,
            y: p.y,
            badge: returned.has(nd.id) ? String(returned.get(nd.id)) : undefined,
            state:
              nd.id === ev.nodeId
                ? ev.action === 'call'
                  ? 'active'
                  : 'found'
                : returned.has(nd.id)
                  ? 'visited'
                  : 'frontier',
          };
        }),
      edges: edges
        .filter((e) => created.has(e.from) && created.has(e.to))
        .map((e) => ({
          ...e,
          state: returned.has(e.to) ? 'visited' : 'active',
        })),
    });
  }

  return normalizeVisualizerSpec({
    mode: 'graph',
    algorithmId: 'recursion_tree',
    title: `Recursion Call Tree: fib(${n})`,
    subtitle: 'Function invocation tree & call stack unwinding',
    inputLabel: 'n (2 - 5)',
    defaultInput: String(n),
    pseudocode: [
      'fib(k):',
      '  if k <= 1: return k',
      '  left = fib(k - 1); right = fib(k - 2)',
      '  return left + right',
    ],
    frames,
  });
}

export function generateRoundRobinSpec(rawInput = '5, 3, 6 | q=2'): VisualizerSpec {
  const parts = (rawInput || '5, 3, 6 | q=2').split('|');
  const bursts = parseNumberList(parts[0], [5, 3, 6]).slice(0, 5).map((n) => Math.max(1, Math.min(12, Math.round(n))));
  const qMatch = (parts[1] || rawInput).match(/q\s*=\s*(\d+)/i);
  const quantum = qMatch ? Math.max(1, Math.min(6, parseInt(qMatch[1], 10))) : 2;

  const procs = bursts.map((b, idx) => ({ name: `P${idx + 1}`, rem: b, burst: b }));
  const segmentsByProc: Record<string, Array<{ label: string; start: number; end: number; state?: 'running' | 'waiting' | 'done' }>> = {};
  procs.forEach((p) => {
    segmentsByProc[p.name] = [];
  });

  let time = 0;
  const ready = [...procs];
  const frames: VisualizerFrame[] = [
    {
      title: 'Processes Ready',
      explanation: `Round Robin scheduling with time quantum q = ${quantum}. Processes: ${procs.map((p) => `${p.name}(${p.burst})`).join(', ')}.`,
      codeLine: 1,
      variables: { time: 0, quantum },
      lanes: procs.map((p) => ({ name: p.name, segments: [] })),
      currentTime: 0,
    },
  ];

  while (ready.length > 0) {
    const p = ready.shift()!;
    const slice = Math.min(quantum, p.rem);
    const start = time;
    time += slice;
    p.rem -= slice;

    segmentsByProc[p.name].push({
      label: `${p.name} (${slice}u)`,
      start,
      end: time,
      state: p.rem === 0 ? 'done' : 'running',
    });

    if (p.rem > 0) {
      ready.push(p);
    }

    frames.push({
      title: `Run ${p.name} [${start}..${time}]`,
      explanation: `${p.name} runs for ${slice} units (${p.rem === 0 ? 'completed!' : `${p.rem} remaining, requeued`}).`,
      codeLine: p.rem === 0 ? 5 : 4,
      variables: { time, running: p.name, remaining: p.rem, quantum },
      lanes: procs.map((pr) => ({
        name: pr.name,
        segments: [...segmentsByProc[pr.name]],
      })),
      currentTime: time,
    });
  }

  return normalizeVisualizerSpec({
    mode: 'timeline',
    algorithmId: 'cpu_rr',
    title: 'OS CPU Scheduling: Round Robin Gantt Visualizer',
    subtitle: `Preemptive time-sliced execution (q = ${quantum})`,
    inputLabel: 'Bursts | Quantum (e.g. 5, 3, 6 | q=2)',
    defaultInput: `${bursts.join(', ')} | q=${quantum}`,
    pseudocode: [
      'readyQueue = allProcesses',
      'while readyQueue not empty:',
      '  p = readyQueue.dequeue()',
      '  run(p, min(q, p.remaining))',
      '  if p.remaining > 0: requeue(p)',
    ],
    frames,
  });
}

export function generateProjectileSpec(rawInput = 'v0=22, angle=45'): VisualizerSpec {
  const vMatch = rawInput.match(/v0?\s*=\s*(\d+(?:\.\d+)?)/i);
  const aMatch = rawInput.match(/angle\s*=\s*(\d+(?:\.\d+)?)/i);
  const v0 = vMatch ? Math.min(50, Math.max(5, Number(vMatch[1]))) : 22;
  const angleDeg = aMatch ? Math.min(85, Math.max(10, Number(aMatch[1]))) : 45;

  const g = 9.81;
  const rad = (angleDeg * Math.PI) / 180;
  const vx = v0 * Math.cos(rad);
  const vy0 = v0 * Math.sin(rad);
  const tFlight = (2 * vy0) / g;
  const maxR = vx * tFlight;
  const maxH = (vy0 * vy0) / (2 * g);
  const steps = 16;

  const fullPath: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * tFlight;
    fullPath.push({
      x: Number((vx * t).toFixed(2)),
      y: Number(Math.max(0, vy0 * t - 0.5 * g * t * t).toFixed(2)),
    });
  }

  const frames: VisualizerFrame[] = [];
  for (let s = 0; s <= steps; s++) {
    const t = (s / steps) * tFlight;
    const x = Number((vx * t).toFixed(2));
    const y = Number(Math.max(0, vy0 * t - 0.5 * g * t * t).toFixed(2));
    const vy = Number((vy0 - g * t).toFixed(2));
    frames.push({
      title: `t = ${t.toFixed(2)}s`,
      explanation: `Position (${x}m, ${y}m) · Velocity vx=${vx.toFixed(1)} m/s, vy=${vy.toFixed(1)} m/s.`,
      codeLine: 3,
      variables: {
        t: `${t.toFixed(2)}s`,
        x: `${x}m`,
        y: `${y}m`,
        vy: `${vy} m/s`,
      },
      plot: {
        xRange: [0, Math.ceil(maxR * 1.1)],
        yRange: [0, Math.ceil(maxH * 1.25)],
        xLabel: 'Distance x (m)',
        yLabel: 'Height y (m)',
        curvePoints: fullPath.slice(0, Math.max(2, Math.round((s / steps) * fullPath.length) + 1)),
        bodies: [{ x, y, r: 7, label: `(${x}, ${y})`, color: '#22d3ee' }],
        vectors: [
          {
            x1: x,
            y1: y,
            x2: Number((x + vx * 0.25).toFixed(2)),
            y2: Number((y + vy * 0.25).toFixed(2)),
            label: 'v',
            color: '#f59e0b',
          },
        ],
        markers: [
          {
            x: Number((maxR / 2).toFixed(2)),
            y: Number(maxH.toFixed(2)),
            label: `Apex ${maxH.toFixed(1)}m`,
            color: '#10b981',
          },
        ],
      },
    });
  }

  return normalizeVisualizerSpec({
    mode: 'canvas',
    algorithmId: 'projectile',
    title: 'Projectile Motion Physics Simulation',
    subtitle: `2D kinematics trajectory for v₀=${v0} m/s, θ=${angleDeg}°`,
    inputLabel: 'Initial Speed & Angle (e.g. v0=22, angle=45)',
    defaultInput: `v0=${v0}, angle=${angleDeg}`,
    pseudocode: [
      'vx = v0 * cos(theta); vy0 = v0 * sin(theta)',
      'for t from 0 to t_flight:',
      '  x(t) = vx * t',
      '  y(t) = vy0 * t - 0.5 * g * t^2',
      '  vy(t) = vy0 - g * t',
    ],
    frames,
  });
}

export function regenerateVisualizerWithCustomInput(
  spec: VisualizerSpec,
  customInput: string
): VisualizerSpec | null {
  const id = (spec.algorithmId || '').toLowerCase();
  const titleLower = (spec.title || '').toLowerCase();

  if (id === 'bubble_sort' || titleLower.includes('bubble sort')) {
    return generateBubbleSortSpec(customInput);
  }
  if (id === 'selection_sort' || titleLower.includes('selection sort')) {
    return generateSelectionSortSpec(customInput);
  }
  if (id === 'insertion_sort' || titleLower.includes('insertion sort')) {
    return generateInsertionSortSpec(customInput);
  }
  if (id === 'quick_sort' || titleLower.includes('quick sort')) {
    return generateQuickSortSpec(customInput);
  }
  if (id === 'merge_sort' || titleLower.includes('merge sort')) {
    return generateMergeSortSpec(customInput);
  }
  if (id === 'binary_search' || titleLower.includes('binary search')) {
    return generateBinarySearchSpec(customInput);
  }
  if (id === 'linear_search' || titleLower.includes('linear search')) {
    return generateLinearSearchSpec(customInput);
  }
  if (id === 'bfs' || /\bbfs\b|breadth[- ]first/i.test(titleLower)) {
    return generateBfsDfsSpec('bfs', customInput);
  }
  if (id === 'dfs' || /\bdfs\b|depth[- ]first/i.test(titleLower)) {
    return generateBfsDfsSpec('dfs', customInput);
  }
  if (id === 'dijkstra' || titleLower.includes('dijkstra')) {
    return generateDijkstraSpec(customInput);
  }
  if (id === 'stack' || /\bstack\b/.test(titleLower)) {
    return generateStackQueueSpec('stack', customInput);
  }
  if (id === 'queue' || /\bqueue\b/.test(titleLower)) {
    return generateStackQueueSpec('queue', customInput);
  }
  if (id === 'dp_fibonacci' || (titleLower.includes('fibonacci') && spec.mode === 'matrix')) {
    return generateDpFibonacciSpec(customInput);
  }
  if (id === 'dp_knapsack' || titleLower.includes('knapsack')) {
    return generateKnapsackDpSpec(customInput);
  }
  if (id === 'recursion_tree' || titleLower.includes('recursion')) {
    return generateRecursionTreeSpec(customInput);
  }
  if (id === 'cpu_rr' || titleLower.includes('round robin')) {
    return generateRoundRobinSpec(customInput);
  }
  if (id === 'projectile' || titleLower.includes('projectile')) {
    return generateProjectileSpec(customInput);
  }
  return null;
}

/**
 * Fallback/auto-detector for explicit algorithm/simulation visualizer requests
 * so well-known visualizers work instantaneously even on offline/live fallback paths.
 */
export function buildDeterministicVisualizerFromPrompt(query: string): VisualizerSpec | null {
  const lower = (query || '').toLowerCase();
  const wantsVisual = /\b(visuali[sz]\w*|animat\w*|step[- ]by[- ]step|simulat\w*|dry run|trace\w*)\b/i.test(lower);
  if (!wantsVisual) return null;

  if (lower.includes('bubble sort')) return generateBubbleSortSpec();
  if (lower.includes('selection sort')) return generateSelectionSortSpec();
  if (lower.includes('insertion sort')) return generateInsertionSortSpec();
  if (lower.includes('quick sort') || lower.includes('quicksort')) return generateQuickSortSpec();
  if (lower.includes('merge sort') || lower.includes('mergesort')) return generateMergeSortSpec();
  if (lower.includes('binary search')) return generateBinarySearchSpec();
  if (lower.includes('linear search')) return generateLinearSearchSpec();
  if (/\bbfs\b|breadth[- ]first/.test(lower)) return generateBfsDfsSpec('bfs');
  if (/\bdfs\b|depth[- ]first/.test(lower)) return generateBfsDfsSpec('dfs');
  if (lower.includes('dijkstra')) return generateDijkstraSpec();
  if (/\bstack\b/.test(lower) && !lower.includes('call stack')) return generateStackQueueSpec('stack');
  if (/\bqueue\b/.test(lower)) return generateStackQueueSpec('queue');
  if (lower.includes('knapsack')) return generateKnapsackDpSpec();
  if (lower.includes('fibonacci') && (lower.includes('dp') || lower.includes('dynamic') || lower.includes('table'))) {
    return generateDpFibonacciSpec();
  }
  if (lower.includes('recursion tree') || lower.includes('recursion')) return generateRecursionTreeSpec();
  if (lower.includes('round robin')) return generateRoundRobinSpec();
  if (lower.includes('projectile')) return generateProjectileSpec();
  return null;
}
