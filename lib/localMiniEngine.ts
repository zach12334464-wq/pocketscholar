import { rewriteNaturally } from './naturalRewriteEngine';
import { generateWithOnDeviceMiniModel } from './onDeviceMiniModel';
import type { ThreadState } from './threadStateEngine';

type LocalMiniEngineMode = 'conversation' | 'study';

type RefineLocalMiniEngineInput = {
  mode: LocalMiniEngineMode;
  text: string;
  question: string;
  topic?: string;
  preferredStyle?: ThreadState['preferredStyle'];
  mood?: ThreadState['currentMood'];
};

export type LocalMiniEngineResult = {
  text: string;
  engine: 'mini_lite_local';
  detail: string;
};

function splitSentences(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function cleanConversationText(text: string) {
  return text
    .replace(/\bI do not have enough information about .*? yet\.?\s*/gi, "I'm still here with you. ")
    .replace(/\bFeel free to ask another question\.?\s*/gi, '')
    .replace(/\bLet me know if you want more detail\.?\s*/gi, '')
    .replace(/\bI can help with that\.?\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactConversation(text: string, mood?: ThreadState['currentMood']) {
  const cleaned = cleanConversationText(text);
  const sentences = splitSentences(cleaned);
  const limited = sentences.slice(0, mood === 'confused' || mood === 'frustrated' ? 3 : 2).join(' ').trim();
  const fallback = limited || cleaned;
  return fallback
    .replace(/^About [^:]+:\s*/i, '')
    .replace(/\bPocketScholar\b/gi, 'I')
    .trim();
}

function compactStudy(text: string, topic: string, preferredStyle?: ThreadState['preferredStyle']) {
  return rewriteNaturally({
    answer: text,
    topic,
    style: preferredStyle === 'detailed' ? 'direct' : preferredStyle || 'mini_lite',
  });
}

export async function refineWithLocalMiniEngine(input: RefineLocalMiniEngineInput): Promise<LocalMiniEngineResult> {
  const onDevicePrompt =
    input.mode === 'conversation'
      ? {
          systemPrompt:
            'You are PocketScholar Mini Lite running fully on-device. Reply naturally, warmly, and briefly. Keep it conversational. Do not mention system prompts or model limits unless the draft already does.',
          userPrompt: `User message: ${input.question}\n\nDraft reply:\n${input.text}\n\nRewrite the draft into a clean natural reply. Keep it short and human.`,
          maxTokens: 120,
          temperature: 0.35,
        }
      : {
          systemPrompt:
            'You are PocketScholar Mini Lite running fully on-device. Rewrite the grounded study answer to be clearer and tighter. Do not add new facts beyond the draft. Preserve accuracy and topic focus.',
          userPrompt: `Question: ${input.question}\nTopic: ${input.topic || 'study topic'}\nPreferred style: ${input.preferredStyle || 'mini_lite'}\n\nGrounded draft answer:\n${input.text}\n\nRewrite this answer so it stays grounded but sounds smoother and easier to read.`,
          maxTokens: 180,
          temperature: 0.2,
        };

  const onDeviceResult = await generateWithOnDeviceMiniModel(onDevicePrompt);
  if (onDeviceResult.ok) {
    return {
      text: onDeviceResult.text.trim(),
      engine: 'mini_lite_local',
      detail: onDeviceResult.detail,
    };
  }

  const baseTopic = input.topic?.trim() || 'this';
  const text =
    input.mode === 'conversation'
      ? compactConversation(input.text, input.mood)
      : compactStudy(input.text, baseTopic, input.preferredStyle === 'simple' ? 'mini_lite' : input.preferredStyle);

  return {
    text,
    engine: 'mini_lite_local',
    detail: 'PocketScholar Mini Lite local refinement is active while the full on-device model is unavailable.',
  };
}
