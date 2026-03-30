import type { StoredChatMessage } from './chatHistory';
import { SUBJECT_CATALOG } from './subjectPacks';

type ConversationIntent =
  | 'greeting'
  | 'farewell'
  | 'thanks'
  | 'identity'
  | 'capabilities'
  | 'feelings'
  | 'motivation'
  | 'joke'
  | 'small_talk'
  | 'check_in'
  | 'compliment'
  | 'help'
  | 'follow_up';

export interface ConversationPackResult {
  matched: boolean;
  answer: string;
  intent?: ConversationIntent;
}

type IntentDefinition = {
  intent: ConversationIntent;
  patterns: RegExp[];
  responses: string[];
};

const CONVERSATION_PACK: IntentDefinition[] = [
  {
    intent: 'greeting',
    patterns: [/^(hi|hey|hello)\b/i],
    responses: ['Hey! What are you studying today?'],
  },
  {
    intent: 'small_talk',
    patterns: [/\b(what's up|whats up|wassup)\b/i],
    responses: ['Not much! Ready to help you study. What do you need?'],
  },
  {
    intent: 'feelings',
    patterns: [/\b(how are you|how you doing|hru|how r u|are you okay|are you ok|you okay|you ok|are u okay|are u ok|you good|are you alright)\b/i],
    responses: ['Doing great and ready to help! What subject are you working on?'],
  },
  {
    intent: 'small_talk',
    patterns: [/^(good|good you|good u|i'm good|im good|doing good|doing okay|doing ok|nice|cool|okay|ok|lol|haha|hmm|oh)\b[?.!]*$/i],
    responses: [
      'Nice. I am here with you. We can keep chatting or jump into a question whenever you want.',
      'Glad to hear it. Want to keep chatting or switch into study mode?',
    ],
  },
  {
    intent: 'motivation',
    patterns: [/\b(i'm bored|im bored|i am bored)\b/i],
    responses: ['Want me to quiz you on something? Tell me a subject.'],
  },
  {
    intent: 'thanks',
    patterns: [/\b(thanks|thank you|thx|appreciate it)\b/i],
    responses: ['No problem! What else do you need help with?'],
  },
  {
    intent: 'farewell',
    patterns: [/\b(bye|goodbye|see you|later|talk to you later|good night)\b/i],
    responses: ['Good luck with your studies! Come back anytime.'],
  },
  {
    intent: 'identity',
    patterns: [/\b(who are you|what are you|tell me about yourself)\b/i],
    responses: [
      'I am PocketScholar, your personal study assistant. Ask me anything about your subjects or download a pack from Library to study offline.',
    ],
  },
  {
    intent: 'capabilities',
    patterns: [/\b(what can you do|how can you help|what do you help with)\b/i],
    responses: [
      'I can help with study questions, quick explanations, quizzes, and casual chat using PocketScholar.',
      'Ask me a subject question, request a quiz, or just tell me what you need help with.',
    ],
  },
  {
    intent: 'feelings',
    patterns: [/\b(i am sad|i'm sad|i feel sad|i am stressed|i'm stressed|i feel overwhelmed|i am tired|i'm tired|i feel down)\b/i],
    responses: [
      'That sounds heavy. We can slow down and talk it through a little, or switch to one small thing you can handle right now.',
      'I am sorry it feels like a lot right now. Tell me the hardest part and we can break it into one next step.',
    ],
  },
  {
    intent: 'motivation',
    patterns: [/\b(motivate me|encourage me|i want to give up|i can't do this|i cant do this|i need motivation)\b/i],
    responses: [
      'You do not need to do everything at once. Just do the next five minutes well.',
      'Progress still counts when it is small. Let us pick one clear next step.',
    ],
  },
  {
    intent: 'joke',
    patterns: [/\b(tell me a joke|say something funny|make me laugh)\b/i],
    responses: [
      'Study joke: I asked the triangle why it looked stressed. It said life had too many angles.',
      'Tiny joke: I tried to organize my thoughts, but they opened too many tabs.',
    ],
  },
  {
    intent: 'check_in',
    patterns: [/\b(are you there|you there|can you hear me|are you real)\b/i],
    responses: ['I am here.', 'Still here and listening.'],
  },
  {
    intent: 'compliment',
    patterns: [/\b(you are smart|you're smart|you are cool|you're cool|you are helpful|you're helpful|good job)\b/i],
    responses: ['Thank you. I am glad this is helping.', 'That is kind of you to say.'],
  },
  {
    intent: 'help',
    patterns: [/\b(help me|can you help|i need help)\b/i],
    responses: [
      'Absolutely. Tell me the subject or question and we will work through it.',
      'Yes. Send me the part that feels confusing and I will help.',
    ],
  },
];

const FOLLOW_UP_PATTERNS = [
  /\b(what was that again|say that again|repeat that|what do you mean|can you explain that|that thing you said)\b/i,
  /\b(remind me|what were we talking about|where were we)\b/i,
];

const CASUAL_FOLLOW_UP_PATTERNS = [
  /^(are you okay|are you ok|you okay|you ok|are u okay|are u ok|you good|are you alright)\b/i,
  /^(good|good you|good u|i'm good|im good|doing good|doing okay|doing ok)\b/i,
  /^(okay|ok|cool|nice|wow|really|seriously)\b[?.!]*$/i,
  /^(lol|lmao|haha|hmm|oh)\b[?.!]*$/i,
  /^(why|how come)\b/i,
];

function hashText(input: string) {
  let value = 0;
  for (let index = 0; index < input.length; index += 1) {
    value = (value * 31 + input.charCodeAt(index)) >>> 0;
  }
  return value;
}

function pickResponse(question: string, responses: string[]) {
  return responses[hashText(question) % responses.length];
}

function getRecentAssistantMessages(messages: StoredChatMessage[], count = 4) {
  return messages
    .filter((message) => message.role === 'ai')
    .slice(-count)
    .map((message) => message.text.trim().toLowerCase());
}

function pickFreshResponse(question: string, responses: string[], messages: StoredChatMessage[]) {
  const recentReplies = new Set(getRecentAssistantMessages(messages));
  const ordered = [...responses].sort((left, right) => hashText(`${question}:${left}`) - hashText(`${question}:${right}`));
  const fresh = ordered.find((response) => !recentReplies.has(response.trim().toLowerCase()));
  return fresh ?? pickResponse(question, responses);
}

function getRecentAssistantMessage(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'ai') ?? null;
}

function getRecentUserMessage(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'user') ?? null;
}

function summarizeTopic(text: string) {
  return text
    .replace(/\b(hi|hey|hello|thanks|thank you|please|can you|help me|tell me|explain|what is|how does|why does|about)\b/gi, ' ')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 5)
    .join(' ')
    .trim();
}

function buildContextualConversationReply(intent: ConversationIntent, baseAnswer: string, messages: StoredChatMessage[]) {
  const recentUser = getRecentUserMessage(messages);
  const recentTopic = recentUser ? summarizeTopic(recentUser.text) : '';

  if (intent === 'greeting' && recentTopic) {
    return `Hey again. We were talking about ${recentTopic}. Want to continue or switch topics?`;
  }

  if (intent === 'thanks' && recentTopic) {
    return `No problem. If you want, we can keep going with ${recentTopic}.`;
  }

  if (intent === 'capabilities' && recentTopic) {
    return `I can help explain topics, generate writing, quiz you, and keep track of the chat. We can also keep going with ${recentTopic} if you want.`;
  }

  if (intent === 'check_in' && recentTopic) {
    return `I am here. We can keep going with ${recentTopic} whenever you are ready.`;
  }

  if (intent === 'help' && recentTopic) {
    return `Absolutely. If you want, we can keep working on ${recentTopic}, or you can switch to a new topic.`;
  }

  if (intent === 'feelings' && recentTopic) {
    return `I am here with you. We can slow down and take ${recentTopic} one small step at a time.`;
  }

  if (intent === 'motivation' && recentTopic) {
    return `You do not need to finish everything at once. Let us just take one clear next step with ${recentTopic}.`;
  }

  return baseAnswer;
}

function isLikelyStudyQuestion(question: string) {
  return /\b(explain|define|solve|formula|equation|history of|what is|why does|how does|calculate|topic|subject|article|pack)\b/i.test(question);
}

const STUDY_TERMS = new Set(
  SUBJECT_CATALOG.flatMap((subject) => [subject.label, subject.id, ...subject.topics, ...subject.advancedTopics])
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((value) => value.length > 2)
);

function normalizeStudyWords(question: string) {
  return question
    .toLowerCase()
    .replace(/\bmaths\b/g, 'mathematics')
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1);
}

function isStudyLikeShortInput(question: string) {
  const words = normalizeStudyWords(question);
  if (words.length === 0 || words.length > 6) return false;
  return words.some((word) => STUDY_TERMS.has(word));
}

function isStudyLikeRequest(question: string) {
  return normalizeStudyWords(question).some((word) => STUDY_TERMS.has(word));
}

function wasRecentConversation(messages: StoredChatMessage[]) {
  const recent = messages
    .filter((message) => message.role !== 'system')
    .slice(-4);

  if (recent.length === 0) {
    return false;
  }

  return recent.every((message) => {
    const text = message.text.trim();
    return !isLikelyStudyQuestion(text) && !isStudyLikeRequest(text);
  });
}

function isConversationalFollowUp(question: string, messages: StoredChatMessage[]) {
  if (isLikelyStudyQuestion(question) || isStudyLikeRequest(question) || isStudyLikeShortInput(question)) {
    return false;
  }

  if (CASUAL_FOLLOW_UP_PATTERNS.some((pattern) => pattern.test(question))) {
    return true;
  }

  const wordCount = question.split(/\s+/).filter(Boolean).length;
  return wasRecentConversation(messages) && wordCount <= 6;
}

export function getConversationPackResponse(question: string, messages: StoredChatMessage[]): ConversationPackResult {
  const trimmed = question.trim();
  if (!trimmed) {
    return { matched: false, answer: '' };
  }

  if (isStudyLikeRequest(trimmed) && /\b(help me|can you help|i need help|teach me|walk me through)\b/i.test(trimmed)) {
    return { matched: false, answer: '' };
  }

  if (isConversationalFollowUp(trimmed, messages)) {
    const recentUser = getRecentUserMessage(messages);
    const recentTopic = recentUser ? summarizeTopic(recentUser.text) : '';
    return {
      matched: true,
      intent: 'small_talk',
      answer: recentTopic
        ? `I'm okay. We were just talking about ${recentTopic}, but we can just chat too if you want.`
        : "I'm okay. I'm here with you, and we can chat or study whenever you want.",
    };
  }

  for (const pattern of FOLLOW_UP_PATTERNS) {
    if (pattern.test(trimmed)) {
      const lastAssistantMessage = getRecentAssistantMessage(messages);
      if (!lastAssistantMessage) {
        return {
          matched: true,
          intent: 'follow_up',
          answer: 'I do not have a previous explanation in this chat yet. Ask me anything and I will pick it up from there.',
        };
      }

      return {
        matched: true,
        intent: 'follow_up',
        answer: lastAssistantMessage.text,
      };
    }
  }

  for (const definition of CONVERSATION_PACK) {
    if (definition.patterns.some((pattern) => pattern.test(trimmed))) {
      const baseAnswer = pickFreshResponse(trimmed, definition.responses, messages);
      return {
        matched: true,
        intent: definition.intent,
        answer: buildContextualConversationReply(definition.intent, baseAnswer, messages),
      };
    }
  }

  return { matched: false, answer: '' };
}
