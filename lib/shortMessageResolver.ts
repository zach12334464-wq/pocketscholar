import type { AskThreadMemorySnapshot } from './askMemory';
import type { StoredChatMessage } from './chatHistory';

export interface ShortMessageResolution {
  kind: 'social' | 'study' | 'unknown';
  rewrittenMessage: string;
  inferredTopic?: string;
}

function lastAssistantMessage(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'ai')?.text ?? '';
}

function lastUserStudyMessage(messages: StoredChatMessage[]) {
  return (
    [...messages]
      .reverse()
      .filter((message) => message.role === 'user')
      .map((message) => message.text.trim())
      .find((text) => /\b(explain|define|what is|how|why|help|solve|study|topic|equation|formula)\b/i.test(text)) ?? ''
  );
}

export function resolveShortMessage(
  message: string,
  messages: StoredChatMessage[],
  snapshot?: AskThreadMemorySnapshot | null
): ShortMessageResolution {
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount > 4) {
    return { kind: 'unknown', rewrittenMessage: trimmed };
  }

  const activeTopic = snapshot?.currentTopic || '';
  const assistantText = lastAssistantMessage(messages);
  const lastStudyText = lastUserStudyMessage(messages);
  const activeMode = snapshot?.threadState?.activeMode || 'study';

  if (/^(okay|ok|cool|nice|really|wow|lol|haha|hmm|oh)\b[!.?]*$/i.test(lower)) {
    return { kind: 'social', rewrittenMessage: trimmed };
  }

  if (/^(why|how|and|what about that|go on|continue|more|again)\b[?.!]*$/i.test(lower)) {
    if (activeMode === 'conversation' && !activeTopic) {
      return { kind: 'social', rewrittenMessage: trimmed };
    }
    const inferredTopic = activeTopic || lastStudyText;
    if (assistantText || inferredTopic) {
      return {
        kind: 'study',
        rewrittenMessage: inferredTopic ? `${lower} about ${inferredTopic}` : `${lower} about that previous explanation`,
        inferredTopic,
      };
    }
  }

  if (/^(it|that|this|same)\b[?.!]*$/i.test(lower) && activeTopic) {
    return {
      kind: 'study',
      rewrittenMessage: `explain ${activeTopic} again`,
      inferredTopic: activeTopic,
    };
  }

  if (/^(wait|hold on|what|huh)\b[?.!]*$/i.test(lower)) {
    return activeMode === 'conversation'
      ? { kind: 'social', rewrittenMessage: trimmed }
      : {
          kind: 'study',
          rewrittenMessage: activeTopic ? `explain ${activeTopic} more simply` : 'explain that more simply',
          inferredTopic: activeTopic || undefined,
        };
  }

  return { kind: 'unknown', rewrittenMessage: trimmed };
}
