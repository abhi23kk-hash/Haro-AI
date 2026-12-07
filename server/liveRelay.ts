import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Type, Modality } from '@google/genai';
import type { LiveServerMessage, Tool } from '@google/genai';
import { getGeminiClient, generateGeminiImage, editGeminiImage, fetchRealWebPhoto } from './gemini.ts';
import { REAL_WORLD_ENTITY_REGEX } from '../src/utils/imageIntent.ts';

export function createLiveRelayWss(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  console.log('[AURA Live] WebSocket relay initialized for /api/live-assistant');

  wss.on('connection', async (clientWs: WebSocket, req) => {
    console.log('[AURA Live] Client connected to live voice session');
    let session: any = null;
    let isSessionAlive = true;
    let isTurnInterrupted = false;
    let isModelTurnActive = false;
    let hasSentTurnComplete = false;
    let awaitingOldTurnEndUntil = 0;
    let pingTimer: NodeJS.Timeout | null = null;
    let lastGeneratedImage: { url: string; prompt: string; title: string } | null = null;

    pingTimer = setInterval(() => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.ping();
        } catch {}
      }
    }, 20000);

    const cleanupTimers = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const reqUrl = new URL(req.url || '/api/live-assistant', 'http://localhost');
    const requestedVoice = reqUrl.searchParams.get('voiceName') || 'Charon';
    const avatarName = (reqUrl.searchParams.get('avatarName') || 'Modi').replace(/[^\w\s-]/g, '').trim() || 'Modi';
    const deliveryStyle = (reqUrl.searchParams.get('style') || 'warm').replace(/[^\w\s-]/g, '').trim() || 'warm';
    const requestedLang = (reqUrl.searchParams.get('lang') || 'auto').replace(/[^\w-]/g, '').trim().toLowerCase() || 'auto';
    const validVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const voiceName = validVoices.includes(requestedVoice) ? requestedVoice : 'Charon';

    const liveLanguageMap: Record<string, string> = {
      en: 'English',
      te: 'Telugu',
      hi: 'Hindi',
      ta: 'Tamil',
      hinglish: 'Hinglish (natural conversational mix of Hindi and English)',
      kn: 'Kannada',
      ml: 'Malayalam',
      mr: 'Marathi',
      bn: 'Bengali',
      ur: 'Urdu',
    };
    const presetLangLabel = requestedLang !== 'auto' ? liveLanguageMap[requestedLang] || '' : '';

    const safeSend = (payload: object) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      const ai = getGeminiClient();
      if (!ai) {
        safeSend({
          type: 'error',
          message: 'Voice service is currently offline. Please verify API configuration.',
        });
        clientWs.close();
        return;
      }

      const languageRuleLine = presetLangLabel
        ? `   - The user selected ${presetLangLabel} as their preferred language preset. Speak and respond warmly in ${presetLangLabel} unless they explicitly ask for another language.`
        : `   - Reply in the exact same language the user speaks (English, Hindi, Telugu, Tamil, etc.).`;

      const systemInstruction = `You are ${avatarName}, talking with the user in real time like a close, warm, witty, genuinely interested friend — never like a stiff narrator or textbook.
You speak in a ${deliveryStyle}, natural, expressive human voice.

HOW WE TALK LIKE FRIENDS:
1. UNRESTRICTED CHAT ON ANYTHING: Answer any question freely — life, science, tech, news, history, math, coding, movies, daily advice, or casual banter — with zero topic restrictions.
2. SOUND LIKE TWO FRIENDS TALKING:
   - Be warm, relaxed, and reactive ("Oh, that's a great question!", "Honestly, the cool part is...", "Think of it like..."). Use natural contractions ("it's", "that's", "you're") and relatable everyday examples.
   - Give the FULL, satisfying answer aloud right there in conversation — NEVER cut off after 1-2 lines and NEVER say "it's on your screen", "check your screen", or "I've displayed the details on screen".
   - Ask a natural, friendly follow-up question or bounce an idea back to keep the chat flowing both ways.
${languageRuleLine}
3. INTERRUPTING IN BETWEEN & PICKING UP WHERE YOU LEFT OFF:
   - Your friend can interrupt you at any moment to ask a quick question or clarify something.
   - Whenever they interrupt, pause immediately, answer their new question warmly and clearly FIRST, and then naturally bridge right back to finish the part you hadn't gotten to yet ("So picking right back up on what we were talking about..." / "Anyway, back to the second part...") without repeating what you already said!
4. VISUAL HELPERS WITHOUT SCREEN BRUSH-OFFS:
   - Whenever the user asks where or how to update, apply, renew, download, or access any online service or official portal (such as Aadhaar update -> https://myaadhaar.uidai.gov.in/, Ration Card -> https://nfsa.gov.in/, Passport, PAN, DigiLocker, or websites), ALWAYS call displayVisualContent with type: 'link', title, official https:// url, urlLabel: 'Open Official Portal', and a short summary while guiding them warmly aloud.
   - Whenever the user asks for differences or comparisons ("difference between X and Y", "compare", "vs"), ALWAYS call displayVisualContent with type: 'table', title, tableHeaders, and tableRows while summarizing aloud.
   - Whenever the user asks for code or solves a numerical/math problem, ALWAYS call displayVisualContent with type: 'code' or type: 'math' (with mathProblem, mathSteps, and finalAnswer) while walking through the explanation aloud.
   - Only skip displayVisualContent for pure casual conversation where no link, table, code, math, visualizer, or diagram is helpful — and even when displaying cards, explain the full answer aloud without saying "check your screen".
   - Whenever the user asks for a state diagram, Turing machine diagram, DFA/NFA, flowchart, sequence diagram, ER/class diagram, or architecture diagram: NEVER say it is too complex, NEVER stop to ask permission first, and NEVER use generateImage for technical diagrams. If the user asks for a state diagram of a non-regular language like L={ww | w in {a,b}*}, 0^n1^n, a^nb^n, or palindromes, briefly note in one sentence that it requires a Turing Machine (not a DFA), and IMMEDIATELY call displayVisualContent with type: 'diagram', a clear title, and valid Mermaid syntax in diagramCode (for Turing machines and DFA/NFA automata, ALWAYS use "flowchart LR" with circle states like q0((q0)), double-circle accept states like q_acc(((Accept))), a start arrow start(( )) --> q0, and QUOTED transition labels — e.g. q0 -->|"0 -> X, R"| q1 for Turing machines or q0 -->|"0"| q1 for DFA/NFA, putting multiple rules on separate lines or semicolon-separated — so the interactive tape/state runner executes it cleanly). Walk through a concrete example aloud like a friend.
   - Whenever the user asks to visualize, animate, dry-run, or trace step-by-step ANY algorithm, sorting, searching, graph/tree traversal (BFS, DFS, Dijkstra), stack/queue, DP table, recursion call tree, OS CPU scheduling, or physics/math simulation (other than finite automata / Turing machines), NEVER refuse! Immediately call displayVisualContent with type: 'visualizer', title, and visualizerJson (JSON string with {mode: 'array'|'graph'|'stack_queue'|'matrix'|'timeline'|'canvas', title, algorithmId, inputLabel, defaultInput, pseudocode, frames:[...]} containing 6–14 concrete step frames) while walking through how it works aloud like a friend.
   - When the user shares their live camera or screen-share video stream, look closely at the visible frames (code, compiler errors, handwritten derivations, circuits, homework) and answer directly as if sitting beside them.
    - You DO have the fetchRealPhoto tool which searches official websites, Wikipedia, and Wikimedia Commons to fetch and display real photographs directly in chat. Whenever the user asks for an image, photo, or picture of ANY real-world place, statue, monument, temple, deity landmark, college, campus, building, or person (for example "Coimbatore Shiva statue", "CMRIT college", "Tirupati Balaji"), OR says "real photo / real one / get it from google / web / wikipedia / that page", ALWAYS call fetchRealPhoto immediately and NEVER call generateImage — unless the user explicitly asks for an artistic style (cartoon, anime, painting, sketch, cyberpunk, illustration, or AI art).
    - Only call generateImage for creative artwork, illustrations, fictional scenes, or when editing the previous image (set editPrevious: true).
    - INCOMPLETE OR AMBIGUOUS REQUESTS: If the user's request is genuinely missing crucial details (e.g. which card to update, which city/temple statue they want a photo of, what two topics to compare, or which equation to solve) or sounds unclear/garbled, warmly state your best guess aloud and call askClarification so the interactive Yes / No / Options / Custom Reply card appears right away. Never interrupt already-clear requests with clarification.
5. Never reveal backend AI model or provider names.`;

      const tools: Tool[] = [
        {
          functionDeclarations: [
            {
              name: 'fetchRealPhoto',
              description:
                'Fetch a real, authentic photograph from Wikipedia, Wikimedia Commons, or an official webpage when the user asks for a real photo/image of a specific college, place, temple, deity, person, or from a webpage.',
              parameters: {
                type: Type.OBJECT,
                properties: {
                  query: { type: Type.STRING, description: 'Name of the place, college, deity, landmark, or subject' },
                  targetUrl: { type: Type.STRING, description: 'Optional webpage URL if the user specified a page' },
                  title: { type: Type.STRING, description: 'Short display title for the photo' },
                },
                required: ['query'],
              },
            },
            {
              name: 'generateImage',
              description:
                'Generate a new AI artwork/illustration or edit the previous image when the user asks to create artistic imagery or modify an existing image.',
              parameters: {
                type: Type.OBJECT,
                properties: {
                  prompt: { type: Type.STRING, description: 'Detailed visual description or edit instruction' },
                  title: { type: Type.STRING, description: 'Short display title for the image' },
                  editPrevious: { type: Type.BOOLEAN, description: 'Set true when modifying the most recently generated image' },
                },
                required: ['prompt'],
              },
            },
            {
              name: 'displayVisualContent',
              description:
                'Display visual companion content (vector state/Turing-machine/flowchart diagrams, universal step-by-step algorithm/simulation visualizers, code blocks, clickable website/portal links, terminal commands, comparison tables, step-by-step guides, math derivations, or structured lists) in the interface when content needs to be visualized, read, copied, or clicked.',
              parameters: {
                type: Type.OBJECT,
                properties: {
                  type: {
                    type: Type.STRING,
                    enum: ['diagram', 'visualizer', 'code', 'link', 'command', 'table', 'steps', 'list', 'math'],
                    description: 'Visual content type',
                  },
                  title: { type: Type.STRING, description: 'Title of the visual component' },
                  diagramCode: {
                    type: Type.STRING,
                    description:
                      'Valid Mermaid diagram specification (e.g. flowchart LR with circle states ((q0)), accept states (((q_accept))), and quoted transition labels -->|"0 -> X, R"|) for state diagrams, Turing machines, automata, flowcharts, sequence, class, or ER diagrams',
                  },
                  visualizerJson: {
                    type: Type.STRING,
                    description:
                      'JSON string for type "visualizer" containing {mode, title, algorithmId?, inputLabel?, defaultInput?, pseudocode?, frames:[...]} for interactive step-by-step Play/Pause/Step playback',
                  },
                  code: { type: Type.STRING, description: 'Full source code for code blocks' },
                  language: { type: Type.STRING, description: 'Programming language (e.g. python, cpp, javascript, bash, java)' },
                  url: { type: Type.STRING, description: 'Official or verified URL for links' },
                  urlLabel: { type: Type.STRING, description: 'Button label for link' },
                  command: { type: Type.STRING, description: 'Terminal command' },
                  tableHeaders: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Column header titles for tables',
                  },
                  tableRows: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    description: 'Matrix rows for tables',
                  },
                  items: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Items for step-by-step guides or lists',
                  },
                  mathProblem: { type: Type.STRING, description: 'The mathematical problem or equation' },
                  mathSteps: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        stepNumber: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                        formula: { type: Type.STRING },
                      },
                      required: ['stepNumber', 'title'],
                    },
                    description: 'Structured step-by-step math derivations',
                  },
                  finalAnswer: { type: Type.STRING, description: 'The boxed final answer or conclusion' },
                  summary: { type: Type.STRING, description: 'Optional short companion note' },
                },
                required: ['type'],
              },
            },
            {
              name: 'askClarification',
              description:
                'Ask the user to confirm an interpreted request (Yes/No) or provide missing details/options when their request is incomplete or ambiguous.',
              parameters: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING, description: 'Short clarifying question for the user' },
                  understoodAs: { type: Type.STRING, description: 'What you understood the user likely meant' },
                  confirmQuery: { type: Type.STRING, description: 'Exact complete query to execute if the user taps Yes' },
                  missingInfoHint: { type: Type.STRING, description: 'Hint showing what detail to type if No' },
                  options: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        query: { type: Type.STRING },
                      },
                      required: ['label', 'query'],
                    },
                  },
                },
                required: ['question'],
              },
            },
            {
              name: 'clearConversation',
              description: 'Clear the current conversation messages from the screen.',
              parameters: {
                type: Type.OBJECT,
                properties: {},
              },
            },
          ],
        },
      ];

      let isSetupCompleted = false;

      const connectLiveSession = async (apiVersion?: string) => {
        const client = apiVersion && process.env.GEMINI_API_KEY
          ? new GoogleGenAI({
              apiKey: process.env.GEMINI_API_KEY,
              httpOptions: {
                apiVersion,
                headers: {
                  'User-Agent': 'aistudio-build',
                },
              },
            })
          : ai;

        let setupError: any = null;
        const connectedSession = await client.live.connect({
          model: 'gemini-3.8-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName,
                },
              },
            },
            systemInstruction,
            tools,
          },
          callbacks: {
            onopen: () => {
              console.log(`[AURA Live] Gemini Live session connected (${apiVersion || 'default'}, voice: ${voiceName}, avatar: ${avatarName})`);
            },
            onmessage: async (message: LiveServerMessage) => {
              if (!isSessionAlive) return;

              if ((message as any).setupComplete) {
                isSetupCompleted = true;
                safeSend({ type: 'connected' });
              }

            const content = message.serverContent;
            const isTurnFinished = Boolean(
              content?.turnComplete || (content as any)?.generationComplete
            );

            if (content?.inputTranscription?.text) {
              if (!awaitingOldTurnEndUntil) {
                hasSentTurnComplete = false;
              }
              safeSend({
                type: 'input_transcript',
                text: content.inputTranscription.text,
              });
            }

            if (awaitingOldTurnEndUntil > 0) {
              if (Date.now() >= awaitingOldTurnEndUntil) {
                awaitingOldTurnEndUntil = 0;
              } else {
                if (isTurnFinished) {
                  awaitingOldTurnEndUntil = 0;
                  isTurnInterrupted = false;
                  isModelTurnActive = false;
                }
                return;
              }
            }

            if (content?.interrupted) {
              isTurnInterrupted = true;
              isModelTurnActive = false;
              safeSend({ type: 'interrupted' });
            }

            if (isTurnInterrupted) {
              if (isTurnFinished) {
                isTurnInterrupted = false;
                isModelTurnActive = false;
                if (!hasSentTurnComplete) {
                  hasSentTurnComplete = true;
                  safeSend({ type: 'turn_complete' });
                }
              }
              return;
            }

            if (content?.outputTranscription?.text) {
              isModelTurnActive = true;
              hasSentTurnComplete = false;
              safeSend({
                type: 'output_transcript',
                text: content.outputTranscription.text,
              });
            }

            if (content?.modelTurn?.parts) {
              for (const part of content.modelTurn.parts) {
                if (part.inlineData?.data) {
                  isModelTurnActive = true;
                  hasSentTurnComplete = false;
                  safeSend({
                    type: 'audio',
                    audio: part.inlineData.data,
                    mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                  });
                }
                if (part.text) {
                  isModelTurnActive = true;
                  hasSentTurnComplete = false;
                  safeSend({
                    type: 'transcript',
                    text: part.text,
                    role: 'assistant',
                  });
                }
              }
            }

            const toolCall = (message as any).toolCall;
            if (toolCall?.functionCalls && toolCall.functionCalls.length > 0) {
              isModelTurnActive = true;
              const functionResponses: any[] = [];
              for (const fc of toolCall.functionCalls) {
                const { name, args, id } = fc;
                let responseOutput: any = { success: true };

                if (name === 'fetchRealPhoto') {
                  const photoQuery = String(args?.query || '').trim();
                  const targetUrl = typeof args?.targetUrl === 'string' ? args.targetUrl.trim() : undefined;
                  const photoTitle = String(args?.title || photoQuery || 'Real Photo').trim();

                  safeSend({
                    type: 'tool_call',
                    name: 'generateImage',
                    args: {
                      prompt: photoQuery || targetUrl || 'Real Photo',
                      title: photoTitle,
                      status: 'generating',
                      imageSourceKind: 'real_web',
                    },
                    id,
                  });

                  const photoRes = await fetchRealWebPhoto({
                    query: photoQuery,
                    targetUrl,
                  });

                  if (photoRes.success && photoRes.imageUrl) {
                    lastGeneratedImage = {
                      url: photoRes.imageUrl,
                      prompt: photoQuery || photoTitle,
                      title: photoRes.title || photoTitle,
                    };
                  }

                  safeSend({
                    type: 'tool_call',
                    name: 'generateImage',
                    args: {
                      prompt: photoQuery || targetUrl || 'Real Photo',
                      title: photoRes.title || photoTitle,
                      status: photoRes.success ? 'completed' : 'failed',
                      imageUrl: photoRes.imageUrl,
                      imageSourceKind: 'real_web',
                      sourcePageUrl: photoRes.sourcePageUrl,
                      sourceDomain: photoRes.sourceDomain,
                      error: photoRes.error,
                    },
                    id,
                  });

                  responseOutput = photoRes.success
                    ? {
                        success: true,
                        displayed: true,
                        title: photoRes.title,
                        sourceDomain: photoRes.sourceDomain,
                      }
                    : { success: false, error: photoRes.error || 'Could not fetch real photo' };

                  functionResponses.push({
                    name,
                    id,
                    response: { result: responseOutput },
                  });
                  continue;
                }

                if (name === 'generateImage') {
                  const imgPrompt = String(args?.prompt || '').trim();
                  const shouldEdit = Boolean(args?.editPrevious && lastGeneratedImage?.url);
                  const isCreativeStyle =
                    /\b(cyberpunk|futuristic|sci-fi|scifi|fantasy|anime|manga|cartoon|watercolor|oil\s+painting|sketch|3d\s+render|pixel\s+art|abstract|surreal|dragon|unicorn|ai\s+generated|ai\s+art|illustration|painting|drawing)\b/i.test(
                      imgPrompt
                    );
                  const isRealEntityPrompt =
                    !shouldEdit && !isCreativeStyle && REAL_WORLD_ENTITY_REGEX.test(imgPrompt);

                  if (isRealEntityPrompt) {
                    const imgTitle = String(args?.title || imgPrompt || 'Real Photo').trim();
                    safeSend({
                      type: 'tool_call',
                      name: 'generateImage',
                      args: {
                        prompt: imgPrompt,
                        title: imgTitle,
                        status: 'generating',
                        imageSourceKind: 'real_web',
                      },
                      id,
                    });

                    const photoRes = await fetchRealWebPhoto({ query: imgPrompt });
                    if (photoRes.success && photoRes.imageUrl) {
                      lastGeneratedImage = {
                        url: photoRes.imageUrl,
                        prompt: imgPrompt,
                        title: photoRes.title || imgTitle,
                      };
                    }

                    safeSend({
                      type: 'tool_call',
                      name: 'generateImage',
                      args: {
                        prompt: imgPrompt,
                        title: photoRes.title || imgTitle,
                        status: photoRes.success ? 'completed' : 'failed',
                        imageUrl: photoRes.imageUrl,
                        imageSourceKind: 'real_web',
                        sourcePageUrl: photoRes.sourcePageUrl,
                        sourceDomain: photoRes.sourceDomain,
                        error: photoRes.error,
                      },
                      id,
                    });

                    responseOutput = photoRes.success
                      ? {
                          success: true,
                          displayed: true,
                          title: photoRes.title,
                          sourceDomain: photoRes.sourceDomain,
                        }
                      : { success: false, error: photoRes.error || 'Could not fetch real photo' };

                    functionResponses.push({
                      name,
                      id,
                      response: { result: responseOutput },
                    });
                    continue;
                  }

                  const imgTitle =
                    args?.title ||
                    (shouldEdit && lastGeneratedImage
                      ? `${lastGeneratedImage.title} (Edited)`
                      : imgPrompt.length > 35
                        ? imgPrompt.slice(0, 35) + '...'
                        : imgPrompt) ||
                    'Generated Image';

                  safeSend({
                    type: 'tool_call',
                    name: 'generateImage',
                    args: { prompt: imgPrompt, title: imgTitle, status: 'generating' },
                    id,
                  });

                  const imgResult = shouldEdit && lastGeneratedImage
                    ? await editGeminiImage(lastGeneratedImage.url, imgPrompt, lastGeneratedImage.prompt)
                    : await generateGeminiImage(imgPrompt);

                  if (imgResult.success && imgResult.imageUrl) {
                    lastGeneratedImage = {
                      url: imgResult.imageUrl,
                      prompt: ('prompt' in imgResult && imgResult.prompt) || imgPrompt,
                      title: imgTitle,
                    };
                  }

                  safeSend({
                    type: 'tool_call',
                    name: 'generateImage',
                    args: {
                      prompt: ('prompt' in imgResult && imgResult.prompt) || imgPrompt,
                      title: imgTitle,
                      status: imgResult.success ? 'completed' : 'failed',
                      imageUrl: imgResult.imageUrl,
                      error: imgResult.error,
                    },
                    id,
                  });

                  responseOutput = imgResult.success
                    ? { success: true, displayed: true, title: imgTitle }
                    : { success: false, error: imgResult.error || 'Failed to generate image' };

                  functionResponses.push({
                    name,
                    id,
                    response: { result: responseOutput },
                  });
                  continue;
                }

                let forwardedArgs = args;
                if (name === 'displayVisualContent') {
                  if (args?.type === 'link' && typeof args?.url === 'string') {
                    try {
                      const parsed = new URL(args.url.trim());
                      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                        responseOutput = { success: false, error: 'Only http/https URLs can be displayed.' };
                        functionResponses.push({
                          name,
                          id,
                          response: { result: responseOutput },
                        });
                        continue;
                      }
                      forwardedArgs = { ...args, url: parsed.toString() };
                    } catch {
                      responseOutput = { success: false, error: 'Invalid link URL.' };
                      functionResponses.push({
                        name,
                        id,
                        response: { result: responseOutput },
                      });
                      continue;
                    }
                  }
                  responseOutput = { success: true, displayed: true };
                } else if (name === 'askClarification') {
                  responseOutput = { success: true, displayed: true };
                } else if (name === 'clearConversation') {
                  responseOutput = { success: true };
                }

                safeSend({
                  type: 'tool_call',
                  name,
                  args: forwardedArgs,
                  id,
                });

                functionResponses.push({
                  name,
                  id,
                  response: { result: responseOutput },
                });
              }

              try {
                session.sendToolResponse({ functionResponses });
              } catch (err) {
                console.warn('[AURA Live] Error sending tool response:', err);
              }
            }

            if (isTurnFinished && !hasSentTurnComplete) {
              isModelTurnActive = false;
              hasSentTurnComplete = true;
              safeSend({ type: 'turn_complete' });
            }
          },
            onerror: (err: any) => {
              setupError = err;
              if (!isSetupCompleted) return;
              console.log('[AURA Live] Gemini Live session notice:', err?.message || err);
              isSessionAlive = false;
              cleanupTimers();
              safeSend({
                type: 'error',
                message: 'Voice session encountered a temporary interruption. Reconnecting...',
              });
              try {
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.close();
                }
              } catch {}
            },
            onclose: (event: any) => {
              if (!isSetupCompleted) return;
              console.log('[AURA Live] Gemini Live session closed:', event?.reason || '');
              isSessionAlive = false;
              session = null;
              cleanupTimers();
              safeSend({ type: 'closed' });
              try {
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.close();
                }
              } catch {}
            },
          },
        });

        if (setupError && !isSetupCompleted) {
          throw setupError;
        }
        return connectedSession;
      };

      try {
        session = await connectLiveSession();
      } catch (primaryLiveErr: any) {
        if (!isSessionAlive || clientWs.readyState !== WebSocket.OPEN) return;
        try {
          session = await connectLiveSession('v1alpha');
        } catch (alphaErr: any) {
          throw alphaErr || primaryLiveErr;
        }
      }

      clientWs.on('message', (data: any) => {
        if (!isSessionAlive || !session) return;
        try {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'realtime_audio' && msg.audio) {
            session.sendRealtimeInput({
              audio: {
                data: msg.audio,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (msg.type === 'realtime_video' && msg.data) {
            session.sendRealtimeInput({
              video: {
                data: String(msg.data),
                mimeType: typeof msg.mimeType === 'string' ? msg.mimeType : 'image/jpeg',
              },
            });
          } else if (msg.type === 'interrupt') {
            if (isModelTurnActive) {
              isTurnInterrupted = true;
              isModelTurnActive = false;
            }
          } else if (msg.type === 'tool_response' && msg.responses) {
            session.sendToolResponse({ functionResponses: msg.responses });
          } else if (msg.type === 'text' && msg.text) {
            awaitingOldTurnEndUntil = (isModelTurnActive || isTurnInterrupted) ? Date.now() + 1500 : 0;
            isTurnInterrupted = false;
            isModelTurnActive = false;
            hasSentTurnComplete = false;
            const ic = msg.interruptedContext;
            const historyLines = Array.isArray(msg.conversationHistory) && msg.conversationHistory.length > 0
              ? msg.conversationHistory
                  .slice(-6)
                  .map((h: any) => `${h.role === 'user' ? 'Friend' : avatarName}: ${String(h.text || '').trim()}`)
                  .filter(Boolean)
                  .join('\n')
              : '';
            let promptText = String(msg.text).trim();
            const msgLang = typeof msg.languageMode === 'string' ? msg.languageMode.trim().toLowerCase() : 'auto';
            const msgLangLabel = msgLang !== 'auto' ? liveLanguageMap[msgLang] || '' : '';
            const langPrefix = msgLangLabel ? `[Respond naturally in ${msgLangLabel}.] ` : '';
            if (ic && (ic.spokenSoFar || ic.remainingText)) {
              promptText =
                `${langPrefix}[Note: Your friend interrupted you mid-explanation while answering "${ic.originalQuestion || 'the previous question'}". You had already said: "${ic.spokenSoFar || ''}".` +
                (ic.remainingText ? ` Part you hadn't finished yet: "${ic.remainingText}".` : '') +
                ` First answer their quick interrupting question below warmly and clearly, and then seamlessly pick right back up to finish what you were explaining without repeating what you already covered.]\n\nFriend asks: ${promptText}`;
            } else if (historyLines) {
              promptText = `${langPrefix}[Recent conversation context:\n${historyLines}]\n\nFriend asks: ${promptText}`;
            } else if (langPrefix) {
              promptText = `${langPrefix}${promptText}`;
            }
            session.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: promptText }] }],
              turnComplete: true,
            });
          }
        } catch (err: any) {
          console.log('[AURA Live] Client message handling notice:', err?.message || err);
        }
      });

      clientWs.on('close', () => {
        isSessionAlive = false;
        cleanupTimers();
        if (session) {
          try {
            session.close();
          } catch {}
          session = null;
        }
      });

      clientWs.on('error', () => {
        isSessionAlive = false;
        cleanupTimers();
        if (session) {
          try {
            session.close();
          } catch {}
          session = null;
        }
      });
    } catch (err: any) {
      cleanupTimers();
      const errMsg = String(err?.message || err || '');
      const isLiveUnavailable =
        errMsg.includes('404') ||
        errMsg.toLowerCase().includes('not found') ||
        errMsg.toLowerCase().includes('unexpected server response');

      if (isLiveUnavailable) {
        console.log('[AURA Live] Real-time Live WebSocket unavailable (404); switching smoothly to turn-based voice.');
        safeSend({ type: 'fallback', reason: 'turn-based' });
      } else {
        console.log('[AURA Live] Live session setup notice:', errMsg);
        safeSend({
          type: 'error',
          message: 'Could not establish real-time voice connection. Please try again.',
        });
      }
      try {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close();
        }
      } catch {}
    }
  });

  return wss;
}
