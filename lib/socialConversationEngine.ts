import type { AskThreadMemorySnapshot } from './askMemory';
import type { StoredChatMessage } from './chatHistory';

function normalizeText(value: string) {
  return value.toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function recentUserTone(messages: StoredChatMessage[]) {
  const recentUser = [...messages]
    .reverse()
    .filter((message) => message.role === 'user')
    .slice(0, 4)
    .map((message) => message.text.toLowerCase())
    .join(' ');

  if (/\b(stressed|tired|sad|upset|angry|frustrated|confused)\b/.test(recentUser)) {
    return 'careful';
  }
  if (/\b(thanks|great|nice|awesome|cool)\b/.test(recentUser)) {
    return 'warm';
  }
  return 'neutral';
}

function getRecentTopic(snapshot?: AskThreadMemorySnapshot | null) {
  return snapshot?.currentTopic?.trim() || '';
}

function getRecentAssistantText(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'ai')?.text.trim() || '';
}

function getRecentUserText(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'user')?.text.trim() || '';
}

function soundsStudyHeavy(text: string) {
  return /\b(subject|topic|study|pack|formula|equation|solve|define|explain)\b/i.test(text);
}

export function refineSocialReply(reply: string, message: string, messages: StoredChatMessage[]) {
  let refined = reply.trim();
  const normalized = normalizeText(refined);
  const lastAssistant = normalizeText(getRecentAssistantText(messages));

  if (normalized === lastAssistant) {
    refined = message.trim().toLowerCase().includes('thanks')
      ? 'You are welcome. I am still here if you want to keep going.'
      : 'I am still with you.';
  }

  if (/sure ask me a study question|what subject are you working on|tell me a subject/i.test(refined) && !soundsStudyHeavy(message)) {
    refined = refined
      .replace(/What subject are you working on\??/gi, 'We can just talk for a moment if you want.')
      .replace(/Tell me a subject\./gi, 'We can keep it light if you want.')
      .replace(/Sure[, ]+ask me a study question[^.?!]*[.?!]?/gi, '')
      .trim();
  }

  const recentUser = getRecentUserText(messages);
  if (/^(really|wow|okay|ok|cool|nice|lol|haha)\b/i.test(message.trim()) && recentUser) {
    refined = refined.replace(/\bjust talk for a minute\b/i, 'keep going at your pace');
  }

  return refined.replace(/\s+/g, ' ').trim();
}

export function buildNaturalSocialReply(
  message: string,
  messages: StoredChatMessage[],
  snapshot?: AskThreadMemorySnapshot | null
) {
  const lower = message.trim().toLowerCase();
  const tone = recentUserTone(messages);
  const recentTopic = getRecentTopic(snapshot);

  if (/\b(hi|hey|hello|yo)\b/.test(lower)) {
    return recentTopic
      ? `Hey. We can pick back up on ${recentTopic}, or just talk for a minute first.`
      : 'Hey. I am here. We can chat or jump into a topic whenever you want.';
  }

  if (/\b(how are you|are you okay|are you ok|you okay|you good)\b/.test(lower)) {
    return recentTopic
      ? `I'm okay. I still have ${recentTopic} in mind, but we do not have to rush back into it.`
      : "I'm okay. I'm here with you.";
  }

  if (/^(okay|ok|cool|nice|really|wow|lol|haha|hmm|oh)\b[!.?]*$/.test(lower)) {
    if (tone === 'careful') {
      return recentTopic
        ? `We can take ${recentTopic} slowly. I can make it simpler, or we can pause and just talk.`
        : 'We can slow down. I can keep things simple.';
    }
    return recentTopic
      ? `Alright. We can keep going with ${recentTopic}, or switch tracks if you want.`
      : 'Alright. I am with you.';
  }

  if (/\b(thanks|thank you|thx)\b/.test(lower)) {
    return recentTopic
      ? `Anytime. If you want, we can keep building on ${recentTopic}.`
      : 'Anytime. I am glad that helped.';
  }

  if (/\b(i'm bored|im bored|motivate me|encourage me)\b/.test(lower)) {
    return recentTopic
      ? `Let us make ${recentTopic} feel lighter. I can turn it into one tiny question or one easy example.`
      : 'Let us make this easier. Give me one topic and I will keep it light.';
  }

  return recentTopic
    ? `I'm still with you. We can keep going with ${recentTopic}, or just talk for a minute.`
    : 'I am here with you. We can talk normally, or switch into study mode whenever you want.';
}
