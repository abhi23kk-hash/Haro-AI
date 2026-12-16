export interface FeatureDetailItem {
  name: string;
  description: string;
}

export interface ReportSection {
  number: string;
  title: string;
  tagline: string;
  overview: string;
  items: FeatureDetailItem[];
  howToUse: string;
}

export const REPORT_SECTIONS: ReportSection[] = [
  {
    number: '01',
    title: 'Interactive Talking Avatar & Live Voice Studio',
    tagline: 'Real-time duplex audio, lip-sync animation, and multilingual voice control',
    overview:
      'Haro centers around an expressive talking portrait assistant (Modi by default, alongside classic presets Maya, Leo, and Sora) driven by phoneme-based viseme lip-sync, subtle breathing, blinking, and pointer-aware gaze tracking.',
    items: [
      {
        name: 'Talk Live Bidirectional Voice (WebSocket)',
        description:
          'Streams microphone PCM audio over /api/live-assistant to gemini-3.8-live with live speech-to-text transcripts, instant audio replies, and automatic fallback to resilient turn-based voice if needed.',
      },
      {
        name: 'Real-Time Barge-In & Paused Context Resume',
        description:
          'Speak while the avatar is talking to interrupt immediately. Haro saves the interrupted explanation and displays a "Paused mid-answer" banner with a Continue button so you can ask a side question and resume right where you left off.',
      },
      {
        name: 'Dual Speech Synthesis & Voice Tuning',
        description:
          'Choose between Gemini Cloud HD Voices (Charon, Fenrir, Zephyr, Puck, Kore) or ultra-low-latency Browser Voice, with sliders for Playback Speed (0.8x to 1.4x) and Pitch (0.8x to 1.25x), plus Hands-Free continuous listening.',
      },
      {
        name: '11 Language Presets & Hindi Signature Greeting',
        description:
          'Switch instantly between Auto-detect, English, Telugu, Hindi, Tamil, Hinglish, Kannada, Malayalam, Marathi, Bengali, and Urdu, or trigger Modi\'s signature Hindi greeting ("Namaskar! Mere pyare Bharatvasiyon...") from the header or stage.',
      },
    ],
    howToUse:
      'Click "Live Voice" or "Talk Live" to talk hands-free, click "Voice Settings" in the header to tune voice persona/speed/pitch, or tap any quick language preset button below the avatar.',
  },
  {
    number: '02',
    title: 'Universal Exam & Interview Test Studio',
    tagline: 'Dedicated full-screen test builder, AI answer grading, and unlimited retry memory',
    overview:
      'Built for competitive exams, university papers (VTU, GATE, KCET, JEE, NEET), technical interviews, and any academic or professional subject. Tests open in a dedicated full-screen Test Studio page with distraction-free solver controls.',
    items: [
      {
        name: 'Interactive Setup Card (0 to 10 Max Questions)',
        description:
          'Configure exact question counts across 5 formats in a single test: MCQ, Answer the Following (Written), Algorithm, Pseudocode, and Runnable Code—enforcing a strict 1 to 10 total combined limit with quick presets and exam focus chips.',
      },
      {
        name: 'Search-Grounded Questions & 3-Dots Provenance Menu',
        description:
          'Generates non-trivial exam and interview problems grounded with web references. Click the top-right 3-dots menu on any question to inspect its Exam/Source, Year, Scheme, Marks, Appearance Frequency, provenance status, and source URL.',
      },
      {
        name: 'Spacious Solver Workspace & AI Rubric Validation',
        description:
          'Answer MCQs interactively or write full solutions inside spacious textareas and starter-code editors. Click "Validate with AI" to get mark-by-mark scoring, strengths, missing rubric points, constructive feedback, and live code execution results.',
      },
      {
        name: 'Create More Like This, Code Execution & Retry Memory',
        description:
          'Generate fresh follow-up variants directly from any question, toggle Model Answer & Marking Points, run code live, save scores across unlimited retries, and browse all past tests in the Saved Tests library or Sidebar Tests tab.',
      },
    ],
    howToUse:
      'Ask Modi "Prepare a VTU Operating Systems test on Deadlocks" or click "Tests" in the conversation toolbar to launch the full-screen Exam Test Studio.',
  },
  {
    number: '03',
    title: 'Interactive Algorithm, Data-Structure & Physics Visualizers',
    tagline: 'Step-by-step animated simulations with custom inputs and code tracing',
    overview:
      'Transforms abstract computer science algorithms, operating system schedulers, and physics motion problems into interactive, frame-by-frame animated stages inside the conversation.',
    items: [
      {
        name: '6 Specialized Visual Rendering Modes',
        description:
          'Supports Array bars & pointers, Graph/Tree node-edge traversals, Stack & Queue containers, Dynamic Programming matrices/grids, OS Timeline Gantt charts, and 2D Canvas physics/vector plots.',
      },
      {
        name: 'Built-In Simulation Engines',
        description:
          'Includes Bubble, Selection, Insertion, Quick, and Merge Sort; Linear and Binary Search; BFS, DFS, and Dijkstra\'s Shortest Path; Stack/Queue operations; DP Fibonacci and 0/1 Knapsack; Recursion Trees; Round-Robin CPU Scheduling; and Projectile Motion.',
      },
      {
        name: 'Playback, Custom Input & Live Inspector',
        description:
          'Play/Pause, Step Forward/Back, adjust speed (0.5x, 1x, 2x, 4x), expand fullscreen, inspect live variables and highlighted pseudocode lines per frame, enter custom inputs to re-run, or inspect/copy the underlying JSON spec.',
      },
    ],
    howToUse:
      'Ask "Visualize Quick Sort on [9, 3, 7, 1, 5]", "Simulate Dijkstra\'s algorithm", or "Show Round-Robin CPU scheduling Gantt simulation".',
  },
  {
    number: '04',
    title: 'Diagram Studio & Live Automata Simulator',
    tagline: 'Mermaid technical diagrams plus interactive DFA, NFA, PDA, and Turing Machine execution',
    overview:
      'Automatically renders structured diagrams using Mermaid and upgrades state-transition diagrams into executable formal-automata simulators.',
    items: [
      {
        name: 'Multi-Format Technical Diagrams',
        description:
          'Generates flowcharts, sequence diagrams, state machines, class diagrams, and ER diagrams with clean syntax normalization, fullscreen lightbox inspection, and one-click SVG or Mermaid code export.',
      },
      {
        name: 'Conversational Diagram Refinement',
        description:
          'Includes a quick "Refine Diagram" input right inside the card so you can ask Haro to add states, error paths, or labels to an existing diagram without starting over.',
      },
      {
        name: 'Executable DFA / NFA / PDA / Turing Machine Simulator',
        description:
          'Detects formal automata diagrams automatically and attaches a live tape/stack/state simulator panel. Test custom input strings, step through transitions, watch active states glow on the SVG, and verify acceptance/rejection.',
      },
    ],
    howToUse:
      'Ask "Draw a DFA accepting strings ending in 01", "Create a Turing Machine diagram for binary increment", or "Show a flowchart for HTTPS handshake".',
  },
  {
    number: '05',
    title: 'Verified Math & MCQ Reasoning Cards',
    tagline: 'KaTeX mathematical typesetting with symbolic and numerical answer verification',
    overview:
      'Presents derivations, equations, and numerical problems cleanly using KaTeX alongside automated sanity checks that verify calculations and match multiple-choice options.',
    items: [
      {
        name: 'Step-by-Step KaTeX Derivation Cards',
        description:
          'Displays the problem statement, numbered derivation steps with explanations and formatted formulas, and a highlighted final answer box.',
      },
      {
        name: 'Automated Verification & MCQ Option Matching',
        description:
          'Runs client/server verification checks to label solutions as Verified, Symbolic Check, or Discrepancy, automatically comparing computed results against provided A/B/C/D options with an expandable audit log.',
      },
    ],
    howToUse:
      'Paste or ask any calculus, algebra, probability, discrete math, or numerical MCQ problem to get a verified step-by-step math card.',
  },
  {
    number: '06',
    title: 'Isolated Code Sandbox & Live Web Component Preview',
    tagline: 'Secure Python & JavaScript execution plus instant HTML/React preview frames',
    overview:
      'Lets you inspect, run, and preview code snippets directly inside chat responses without leaving the workspace.',
    items: [
      {
        name: 'Hardened Server-Side Code Execution (/api/execute-code)',
        description:
          'Runs Python (isolated mode -I -B) and Node.js/JavaScript (--max-old-space-size=64) in stripped-environment subprocesses with a 4.5-second timeout, 256KB output cap, and destructive-command safety filtering.',
      },
      {
        name: 'Interactive HTML, JS & React Live Preview',
        description:
          'For HTML, JavaScript, JSX, and React code blocks, toggle between Code and Preview tabs to render live UI inside a sandboxed iframe with Tailwind CSS and React/Babel support plus fullscreen mode.',
      },
    ],
    howToUse:
      'Ask "Write Python code for merge sort and run it" or "Build an interactive React Pomodoro timer component" and click Run or Preview.',
  },
  {
    number: '07',
    title: 'AI Image Generation, Conversational Editing & Real Web Photos',
    tagline: 'Create custom artwork, iteratively edit images, or fetch real attributed photographs',
    overview:
      'Distinguishes between requests for original AI artwork/illustrations and requests for genuine real-world photographs of people, places, or news.',
    items: [
      {
        name: 'Gemini Image Studio & Disk Persistence',
        description:
          'Generates high-quality images via /api/generate-image with custom aspect ratios, saves generated assets cleanly on disk (/api/images/:fileName) so they survive reloads, and offers fullscreen lightbox viewing and downloads.',
      },
      {
        name: 'In-Card Conversational Image Editing',
        description:
          'Every generated or uploaded image card includes an "Edit this image" bar (/api/edit-image) to change backgrounds, lighting, styles, or elements directly from the existing image.',
      },
      {
        name: 'Real Web Photo Finder (/api/fetch-real-image)',
        description:
          'When you ask for a real photo of a landmark, person, or event, Haro retrieves authentic photographs via Wikipedia/Wikimedia and Google Search pages with source domain attribution and clickable page links.',
      },
    ],
    howToUse:
      'Say "Generate an image of a futuristic library at sunset", edit it in-card with "Make it rainy cyberpunk", or ask "Show me a real photo of ISRO Gaganyaan rocket".',
  },
  {
    number: '08',
    title: 'Multimodal Vision: Camera, Screen Share & Document Reading',
    tagline: 'Share live video, screen tabs, screenshots, PDFs, Office docs, and code files',
    overview:
      'Gives Haro visual and document awareness across live streams, clipboard screenshots, and multi-format uploads.',
    items: [
      {
        name: 'Live Camera & Screen/Tab Share',
        description:
          'Toggle Camera or Screen Share right beside the chat input bar. Streams frames into Talk Live sessions or lets you click "Ask about this view" to capture and explain what is currently visible.',
      },
      {
        name: 'Drag-and-Drop, Clipboard Paste & Vision Modal',
        description:
          'Drop files directly onto the conversation panel, paste screenshots with Ctrl+V / Cmd+V, or use the attachment modal with live preview.',
      },
      {
        name: 'Multi-Format Server Parser (server/fileParser.ts)',
        description:
          'Extracts and reads PNG/JPEG/WEBP/GIF images, PDFs, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), OpenDocument (.odt/.ods/.odp), Markdown, CSV, JSON, HTML, and 25+ programming file formats up to 85,000 characters.',
      },
    ],
    howToUse:
      'Press Ctrl+V to paste a screenshot, drag a PDF/DOCX onto the chat window, or click the Camera or Monitor icon to share your live view.',
  },
  {
    number: '09',
    title: 'Live Real-Time Widgets, Web Grounding & Smart Clarification',
    tagline: 'Weather forecasts, live cricket scores, market tickers, news summaries, and disambiguation',
    overview:
      'Connects real-time public data feeds and Google Search grounding directly to rich visual cards instead of plain text walls.',
    items: [
      {
        name: 'Weather, Cricket & Market Pulse Cards',
        description:
          'Displays dedicated interactive cards for local weather and multi-day forecasts, live/upcoming/completed cricket match scorecards, and stock/index/crypto quotes with sparklines and USD-to-INR conversion.',
      },
      {
        name: 'Source Summary Cards & Verified Citations',
        description:
          'Organizes web, article, and YouTube findings into structured SourceSummary cards with key takeaways, domain badges, and clickable follow-up prompts.',
      },
      {
        name: 'Smart Clarification Cards',
        description:
          'When a question is ambiguous or underspecified, Haro presents quick 1-tap intent options plus a custom refinement box before running the full pipeline.',
      },
    ],
    howToUse:
      'Ask "Weather in Bengaluru today", "Live cricket score", "Nifty 50 and Bitcoin price today", or "Latest AI news".',
  },
  {
    number: '10',
    title: 'Adaptive Quizzes, Persistent Memory, Study Notes & Exports',
    tagline: 'Flashcards, personalized topic tracking, session history, Markdown & PDF exports',
    overview:
      'Remembers your learning profile, past tests, conversations, and saved visual artifacts across sessions with instant export options.',
    items: [
      {
        name: 'Interactive Quiz & Flip-Card Flashcard Decks',
        description:
          'Click "Quiz Me" on any answer or ask for a quick quiz to launch adaptive MCQs with hints, explanations, and flippable study flashcards backed by /api/quiz/generate and topic mastery tracking (/api/learning).',
      },
      {
        name: 'Personal Memory & Daily Learning Briefing',
        description:
          'Stores goals, preferences, skills, interests, and mistakes (/api/memory), and generates tailored daily briefings (/api/briefing) highlighting revision topics.',
      },
      {
        name: 'Unified Sidebar & One-Click Markdown / PDF Export',
        description:
          'Browse and search Sessions, Saved Notes (preserving attached diagrams, math, code, and images), and Saved Tests in the History Sidebar. Export any conversation or note collection as .md or print-ready PDF.',
      },
    ],
    howToUse:
      'Click "Save Note" or "Quiz Me" on any assistant reply, open "History" to search chats/notes/tests, or click ".md" / "PDF" in the conversation header.',
  },
];

export const SUMMARY_MATRIX: Array<{ area: string; surface: string; keyCapabilities: string }> = [
  {
    area: 'Voice & Avatar',
    surface: 'Avatar Stage + Talk Live + Settings',
    keyCapabilities: 'Modi & 3 presets, viseme lip-sync, barge-in resume, 11 languages, 5 HD voices',
  },
  {
    area: 'Exam Test Studio',
    surface: 'Full-Page Studio + Chat Cards + Sidebar',
    keyCapabilities: '0-10 mixed formats, 3-dots PYQ metadata, AI grading, More Like This, retry memory',
  },
  {
    area: 'STEM Visualizers',
    surface: 'Inline Stage + Fullscreen Modal',
    keyCapabilities: 'Sorting, Graphs, Dijkstra, DP Matrices, CPU Gantt, 2D Physics, custom inputs',
  },
  {
    area: 'Diagrams & Automata',
    surface: 'Mermaid Card + Automata Panel',
    keyCapabilities: 'Flow/Sequence/State/ER/Class, Refine input, executable DFA/NFA/PDA/TM',
  },
  {
    area: 'Math & Code Sandbox',
    surface: 'KaTeX Card + Code/Preview Tabs',
    keyCapabilities: 'Symbolic/MCQ check, Python & JS sandbox (4.5s timeout), live React/HTML iframe',
  },
  {
    area: 'Images & Web Photos',
    surface: 'Artifact Card + Lightbox',
    keyCapabilities: 'Gemini generation, in-card image edits, real web photos with attribution',
  },
  {
    area: 'Multimodal Vision',
    surface: 'HUD Bar + Upload Modal + Ctrl+V',
    keyCapabilities: 'Live camera/screen share, PDF/DOCX/XLSX/PPTX/code parsing up to 85k chars',
  },
  {
    area: 'Live Widgets & Memory',
    surface: 'Pulse Cards + History Sidebar',
    keyCapabilities: 'Weather, Cricket, Markets, News, Flashcards, Notes, .md & PDF exports',
  },
];

export function featuresReportToMarkdown(): string {
  const lines: string[] = [
    '# Haro — Complete Application & Feature Report',
    '',
    'A comprehensive guide to every module, studio, visualizer, and tool built into Haro.',
    '',
  ];
  for (const sec of REPORT_SECTIONS) {
    lines.push(`## ${sec.number}. ${sec.title}`);
    lines.push(`*${sec.tagline}*`, '', sec.overview, '');
    for (const item of sec.items) {
      lines.push(`- **${item.name}**: ${item.description}`);
    }
    lines.push('', `> **Try it:** ${sec.howToUse}`, '');
  }
  lines.push('## Quick-Reference Feature Matrix', '');
  lines.push('| Feature Area | Where to Find It | Key Capabilities |');
  lines.push('| --- | --- | --- |');
  for (const row of SUMMARY_MATRIX) {
    lines.push(`| ${row.area} | ${row.surface} | ${row.keyCapabilities} |`);
  }
  return lines.join('\n');
}
