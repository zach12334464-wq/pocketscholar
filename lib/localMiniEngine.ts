import { generateWithOnDeviceMiniModel, getOnDeviceMiniModelDownloadState, getOnDeviceMiniModelStatus } from './onDeviceMiniModel';

type LocalMiniEngineMode = 'conversation' | 'study';

type RefineLocalMiniEngineInput = {
  mode: LocalMiniEngineMode;
  text: string;
  question: string;
  topic?: string;
  preferredStyle?: string;
  mood?: string;
};

type AnswerWithLocalMiniEngineInput = {
  question: string;
  topic: string;
  context: string;
  memoryContext?: string;
  contextLabel?: string;
};

type ChatWithLocalMiniEngineInput = {
  question: string;
  memoryContext?: string;
  recentContext?: string;
};

export type LocalMiniEngineResult = {
  text: string;
  engine: 'mini_lite_local';
  detail: string;
};

const MAX_CHAT_QUESTION_CHARS = 480;
const MAX_CHAT_MEMORY_CHARS = 700;
const MAX_CHAT_RECENT_CONTEXT_CHARS = 900;
const MAX_STUDY_MEMORY_CHARS = 700;
const MAX_STUDY_CONTEXT_CHARS = 3200;

function splitSentences(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function compactFallbackText(text: string, limit: number) {
  const sentences = splitSentences(text);
  return sentences.slice(0, limit).join(' ').trim() || text.trim();
}

function trimForOfflineModel(text: string | undefined, maxChars: number) {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return '';
  }

  if (normalized.length <= maxChars) {
    return normalized;
  }

  return `${normalized.slice(0, maxChars).trim()}...`;
}

function postProcessAssistantReply(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\b(?:as an ai|as a language model)\b/gi, 'as your assistant')
    .replace(/\bI do not have personal opinions, but\b/gi, '')
    .replace(/\bHere(?:'s| is) a concise answer:\s*/gi, '')
    .replace(/\bCertainly[,.!\s]*/gi, '')
    .replace(/\bSure[,.!\s]*/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeReplyParagraphs(text: string) {
  const compact = postProcessAssistantReply(text);
  const parts = compact
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length <= 1) {
    return compact;
  }

  return parts.join('\n\n');
}

function looksLikeFollowUp(question: string) {
  return (
    question.length < 120 &&
    /\b(why|how so|what do you mean|explain more|go on|continue|and then|then what|give steps|more detail|example|examples|oh|okay|ok|i see|really|and|so|what about|tell me more|that makes sense)\b/i.test(
      question
    )
  ) || /^(why|how|more|continue|example|examples|oh|okay|ok|i see|really|and|so|what about|tell me more)\??$/i.test(question.trim());
}

function buildFollowUpHint(question: string, recentContext?: string) {
  if (!looksLikeFollowUp(question) || !recentContext) {
    return '';
  }

  const reversedLines = recentContext
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .reverse();
  const lastAssistantLine = reversedLines.find((line) => line.startsWith('Assistant:'));
  const lastUserLine = reversedLines.find((line) => line.startsWith('User:'));

  if (!lastAssistantLine || !lastUserLine) {
    return 'Treat this as a follow-up to the last answer in the conversation.';
  }

  return `The student previously asked: ${trimForOfflineModel(lastUserLine.replace(/^User:\s*/, ''), 220)}
You answered: ${trimForOfflineModel(lastAssistantLine.replace(/^Assistant:\s*/, ''), 220)}
Now continue naturally from that answer.`;
}

function isLowQualityReply(text: string, question: string) {
  const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!normalized) {
    return true;
  }

  if (normalized.length < 24 && question.length > 20) {
    return true;
  }

  return (
    /^(i am ready and listening|please try that again|i do not know|i'm not sure)\b/i.test(normalized) ||
    (looksLikeFollowUp(question) && normalized.length < 48)
  );
}

function buildContextFallbackReply(question: string, recentContext?: string) {
  const trimmedQuestion = trimForOfflineModel(question, 220);
  const lastAssistantLine = recentContext
    ?.split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .reverse()
    .find((line) => line.startsWith('Assistant:'));

  if (lastAssistantLine && looksLikeFollowUp(trimmedQuestion)) {
    const prior = lastAssistantLine.replace(/^Assistant:\s*/, '');
    return `Here is the simpler version: ${trimForOfflineModel(prior, 220)}\n\nIf you want, ask that again in one short sentence and I will break it down step by step.`;
  }

  return 'I am still here, but private mode needs a simpler version of that request right now. Send it in one short sentence and I will answer as clearly as I can.';
}

async function getOfflineRuntimeGuard() {
  const [status, downloadState] = await Promise.all([
    getOnDeviceMiniModelStatus().catch(() => null),
    getOnDeviceMiniModelDownloadState().catch(() => null),
  ]);

  if (downloadState?.phase === 'repairing' || downloadState?.phase === 'verifying') {
    return {
      allowGeneration: false,
      detail: downloadState.detail || 'Offline AI is temporarily unavailable on Android while a crash fix rolls out.',
    };
  }

  if (downloadState?.phase === 'downloading') {
    return {
      allowGeneration: false,
      detail: downloadState.detail || 'Offline AI is still downloading and preparing on this device.',
    };
  }

  if (!status?.ready) {
    return {
      allowGeneration: false,
      detail: status?.detail || downloadState?.detail || 'Offline AI is not ready yet.',
    };
  }

  return {
    allowGeneration: true,
    detail: status.detail,
  };
}

async function generateWithOfflineRuntimeGuard(input: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
}) {
  const guard = await getOfflineRuntimeGuard();
  if (!guard.allowGeneration) {
    return {
      ok: false as const,
      reason: 'generation_failed' as const,
      detail: guard.detail,
    };
  }

  return generateWithOnDeviceMiniModel(input).catch(() => ({
    ok: false as const,
    reason: 'generation_failed' as const,
    detail: 'Offline AI could not complete that request safely just now.',
  }));
}

function compactRecentConversationForOffline(recentContext?: string) {
  const lines = (recentContext || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length <= 13) {
    return trimForOfflineModel(lines.join('\n'), MAX_CHAT_RECENT_CONTEXT_CHARS);
  }

  const summaryLines = lines
    .slice(0, -10)
    .map((line) => trimForOfflineModel(line.replace(/^Conversation summary:\s*/i, ''), 90))
    .filter(Boolean)
    .slice(-3)
    .map((line, index) => `Earlier context ${index + 1}: ${line}`);
  const liveLines = lines.slice(-10);
  return trimForOfflineModel([...summaryLines, ...liveLines].join('\n'), MAX_CHAT_RECENT_CONTEXT_CHARS);
}

async function generateOfflineChatReply(params: {
  question: string;
  memoryContext?: string;
  recentContext?: string;
  maxTokens: number;
  temperature: number;
}) {
  const normalizedQuestion = trimForOfflineModel(params.question, MAX_CHAT_QUESTION_CHARS);
  const memoryContext = trimForOfflineModel(params.memoryContext, MAX_CHAT_MEMORY_CHARS);
  const recentContext = compactRecentConversationForOffline(params.recentContext);
  const followUpHint = buildFollowUpHint(normalizedQuestion, recentContext);
  const primarySystemPrompt =
    'You are PocketScholar running fully on-device. Reply like a polished everyday assistant: warm, clear, direct, and natural. Continue the conversation instead of starting over. Keep answers concise but useful. Prefer clean paragraphs or short steps. If you are uncertain, say so plainly instead of inventing facts. Use learner memory only to personalize tone, not to fabricate knowledge.';
  const primaryUserPrompt = `<start_of_turn>user
${primarySystemPrompt}

Recent conversation:
${recentContext || 'No recent conversation context.'}

Follow-up hint:
${followUpHint || 'No special follow-up handling needed.'}

Learner memory:
${memoryContext || 'No learner memory available.'}

${normalizedQuestion}<end_of_turn>
<start_of_turn>model
`;

  const primaryAttempt = await generateWithOfflineRuntimeGuard({
    systemPrompt: '',
    userPrompt: primaryUserPrompt,
    maxTokens: params.maxTokens,
    temperature: params.temperature,
  });

  if (primaryAttempt.ok && !isLowQualityReply(primaryAttempt.text, normalizedQuestion)) {
    return primaryAttempt;
  }

  const secondSystemPrompt =
    'You are PocketScholar running fully on-device. Give a short, clear, safe answer. Keep it concrete. Use 1 short paragraph or up to 3 bullet-style steps. If this is a follow-up, continue from the previous answer instead of changing topics. Do not add facts you are unsure about.';
  const secondQuestion = trimForOfflineModel(normalizedQuestion, 220);
  const secondRecentContext = trimForOfflineModel(recentContext, 420) || 'No recent conversation context.';
  const secondUserPrompt = `<start_of_turn>user
${secondSystemPrompt}

Recent conversation:
${secondRecentContext}

${followUpHint || 'No special follow-up handling needed.'}

Learner memory:
${memoryContext || 'No learner memory available.'}

${secondQuestion}<end_of_turn>
<start_of_turn>model
`;

  const secondAttempt = await generateWithOfflineRuntimeGuard({
    systemPrompt: '',
    userPrompt: secondUserPrompt,
    maxTokens: Math.min(params.maxTokens, 96),
    temperature: 0.12,
  });

  if (secondAttempt.ok) {
    return secondAttempt;
  }

  return {
    ok: true,
    text: buildContextFallbackReply(normalizedQuestion, recentContext),
    detail: secondAttempt.detail,
  };
}

export async function refineWithLocalMiniEngine(input: RefineLocalMiniEngineInput): Promise<LocalMiniEngineResult> {
  const onDevicePrompt =
    input.mode === 'conversation'
      ? {
          systemPrompt:
            'You are PocketScholar Mini Lite running on-device. Rewrite the draft into a brief natural reply. Keep the meaning. Do not add new facts.',
          userPrompt: `Question: ${input.question}\n\nDraft:\n${input.text}`,
          maxTokens: 120,
          temperature: 0.35,
        }
      : {
          systemPrompt:
            'You are PocketScholar Mini Lite running on-device. Rewrite the grounded study draft so it is clearer and easier to read. Do not add new facts.',
          userPrompt: `Question: ${input.question}\nTopic: ${input.topic || 'study topic'}\nStyle: ${input.preferredStyle || 'clear'}\n\nDraft:\n${input.text}`,
          maxTokens: 180,
          temperature: 0.2,
        };

  const onDeviceResult = await generateWithOfflineRuntimeGuard(onDevicePrompt);
  if (onDeviceResult.ok) {
    return {
      text: onDeviceResult.text.trim(),
      engine: 'mini_lite_local',
      detail: 'Answered from your private offline study files.',
    };
  }

  return {
    text: compactFallbackText(input.text, input.mode === 'conversation' ? 2 : 4),
    engine: 'mini_lite_local',
    detail: 'Formatted locally from saved study content.',
  };
}

export async function answerWithLocalMiniEngine(input: AnswerWithLocalMiniEngineInput): Promise<LocalMiniEngineResult> {
  const safeMemoryContext = trimForOfflineModel(input.memoryContext, MAX_STUDY_MEMORY_CHARS);
  const safeContext = trimForOfflineModel(input.context, MAX_STUDY_CONTEXT_CHARS);
  const onDeviceResult = await generateWithOfflineRuntimeGuard({
    systemPrompt:
      'You are PocketScholar Mini Lite running on-device. Answer the question using only the supplied local context. If the context is too thin, say that clearly and do not invent facts. Use the learner memory only to personalize tone and emphasis, not to invent knowledge.',
    userPrompt: `Question: ${trimForOfflineModel(input.question, 320)}\nTopic: ${trimForOfflineModel(input.topic, 120)}\n\nLearner memory:\n${safeMemoryContext || 'No study-memory context was provided.'}\n\n${input.contextLabel || 'Local context'}:\n${safeContext}`,
    maxTokens: 256,
    temperature: 0.16,
  });

  if (onDeviceResult.ok) {
    return {
      text: onDeviceResult.text.trim(),
      engine: 'mini_lite_local',
      detail: 'Answered from your private offline study files.',
    };
  }

  const fallback = compactFallbackText(input.context, 4);
  const text = fallback
    ? `${fallback}\n\nI answered from the saved study material already on your device.`
    : 'I do not have enough detail in your downloaded Library packs to answer that fully yet.';

  return {
    text,
    engine: 'mini_lite_local',
    detail: 'Answered from the saved study material already on your device.',
  };
}

export async function chatWithLocalMiniEngine(input: ChatWithLocalMiniEngineInput): Promise<LocalMiniEngineResult> {
  const normalizedQuestion = trimForOfflineModel(input.question.trim(), MAX_CHAT_QUESTION_CHARS);
  if (/^(hi|hello|hey|yo|sup|good morning|good afternoon|good evening)\b[!.? ]*$/i.test(normalizedQuestion)) {
    return {
      text: 'Hello. I am ready and listening. Ask me anything and I will help with what is available on this device.',
      engine: 'mini_lite_local',
      detail: 'Private mode answered on your device.',
    };
  }

  const questionLength = normalizedQuestion.length;
  const looksComplex =
    questionLength > 220 ||
    /\b(compare|explain|analyze|analyse|why|how|steps|essay|detailed|difference|summarize|summary)\b/i.test(normalizedQuestion);
  const maxTokens = looksComplex ? 256 : questionLength > 90 ? 192 : 160;
  const temperature = looksComplex ? 0.14 : 0.18;

  const onDeviceResult = await generateOfflineChatReply({
    question: normalizedQuestion,
    memoryContext: input.memoryContext,
    recentContext: input.recentContext,
    maxTokens,
    temperature,
  });

  if (onDeviceResult.ok) {
    return {
      text: normalizeReplyParagraphs(onDeviceResult.text),
      engine: 'mini_lite_local',
      detail: 'Private mode answered on your device.',
    };
  }

  return {
    text: buildContextFallbackReply(normalizedQuestion, input.recentContext),
    engine: 'mini_lite_local',
    detail: onDeviceResult.detail || 'Offline AI could not complete that request safely just now.',
  };
}
