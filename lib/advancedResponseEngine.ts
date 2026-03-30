import type { ParsedIntent, ReadingLevel } from './nlu';

type AdvancedResponseInput = {
  query: string;
  topic: string;
  subject: string;
  intent: ParsedIntent;
  readingLevel: ReadingLevel;
  baseAnswer: string;
  confidenceScore: number;
  sourceSentences: string[];
  rollingSummary?: string;
};

function splitSentences(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function uniqueSentences(sentences: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const sentence of sentences) {
    const key = sentence
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(sentence.trim());
  }

  return result;
}

function appendSection(answer: string, section: string) {
  const trimmed = section.trim();
  if (!trimmed) return answer.trim();
  return [answer.trim(), trimmed].filter(Boolean).join('\n\n').trim();
}

function toSentenceCase(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function cleanLeadIn(text: string) {
  return text
    .replace(/^(good question|let me explain|here is what you need to know|here is a clear breakdown|so here is what you need to know)[:!,.\s-]*/i, '')
    .trim();
}

function buildDirectAnswer(topic: string, intent: ParsedIntent, sentences: string[], subject: string) {
  const primary = cleanLeadIn(sentences[0] || '');
  if (primary) {
    if (intent.intent === 'comparison') {
      return primary;
    }

    if (primary.toLowerCase().includes(topic.toLowerCase())) {
      return toSentenceCase(primary);
    }

    if (intent.intent === 'definition') {
      return `${topic} is ${primary.charAt(0).toLowerCase()}${primary.slice(1)}`.trim();
    }

    return `About ${topic}: ${primary}`.trim();
  }

  return `About ${topic}: this topic belongs to ${subject}, and I am focusing on the strongest offline points I could verify.`;
}

function buildBridge(query: string, topic: string, rollingSummary?: string) {
  if (!rollingSummary) return '';
  if (!/\b(it|that|this|again|more|continue|same)\b/i.test(query)) return '';
  return `Staying with ${topic}, here is the next part that matters most.`;
}

function buildDeeperSection(intent: ParsedIntent, sentences: string[], readingLevel: ReadingLevel) {
  const remaining = uniqueSentences(sentences.slice(1)).slice(0, readingLevel === 'beginner' ? 2 : 3);
  if (remaining.length === 0) return '';

  if (intent.intent === 'helpMe' || intent.intent === 'howTo' || intent.sentiment === 'confused') {
    return ['Step by step:', ...remaining.map((sentence, index) => `${index + 1}. ${toSentenceCase(sentence)}`)].join('\n');
  }

  if (intent.intent === 'comparison') {
    return `What matters most here is ${remaining.join(' ')}`.trim();
  }

  if (intent.intent === 'example') {
    return `Example: ${remaining[0]}`;
  }

  return remaining.join(' ');
}

function buildConfidenceNote(topic: string, confidenceScore: number) {
  if (confidenceScore >= 55) return '';
  if (confidenceScore >= 35) {
    return `I am keeping this focused on the clearest offline evidence I found about ${topic}.`;
  }

  return `My offline evidence for ${topic} is still thin, so I am giving you the safest version instead of guessing.`;
}

function buildMemoryAwarePrompt(topic: string, query: string, intent: ParsedIntent) {
  if (intent.intent === 'conversation') return '';
  if (/\b(help me|teach me|walk me through|break it down)\b/i.test(query)) {
    return `I am going to keep this practical and easy to follow.`;
  }
  if (/\b(why|how)\b/i.test(query)) {
    return `I am focusing on the cause and logic, not just a definition.`;
  }
  return topic ? `I am staying centered on ${topic} so the answer does not drift.` : '';
}

export function planAdvancedOfflineAnswer(input: AdvancedResponseInput) {
  const allSentences = uniqueSentences([
    ...splitSentences(input.baseAnswer),
    ...input.sourceSentences.slice(0, 2).map((sentence) => sentence.trim()),
  ]).filter(Boolean);

  const directAnswer = buildDirectAnswer(input.topic, input.intent, allSentences, input.subject);
  const bridge = buildBridge(input.query, input.topic, input.rollingSummary);
  const memoryAwarePrompt = buildMemoryAwarePrompt(input.topic, input.query, input.intent);
  const deeperSection = buildDeeperSection(input.intent, allSentences, input.readingLevel);
  const confidenceNote = buildConfidenceNote(input.topic, input.confidenceScore);

  let answer = directAnswer;
  if (bridge) {
    answer = `${bridge}\n\n${answer}`;
  }
  if (memoryAwarePrompt) {
    answer = appendSection(answer, memoryAwarePrompt);
  }
  if (deeperSection) {
    answer = appendSection(answer, deeperSection);
  }
  if (confidenceNote) {
    answer = appendSection(answer, confidenceNote);
  }

  return answer.trim();
}

export function selfReviewOfflineAnswer(answer: string, topic: string) {
  let reviewed = answer
    .replace(/\b(sure[, ]+ask me a study question[^.\n!?]*[.!?]?)/gi, '')
    .replace(/\b(just tell me what you need help with[^.\n!?]*[.!?]?)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const sentences = uniqueSentences(splitSentences(reviewed));
  reviewed = sentences.join(' ').trim();

  if (reviewed && !new RegExp(`\\b${topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(reviewed.slice(0, 160))) {
    reviewed = `About ${topic}: ${reviewed}`;
  }

  return reviewed.trim();
}

export function deliberateOfflineAnswer(answer: string, topic: string, sourceSentences: string[], confidenceScore: number) {
  let deliberated = answer.trim();
  const sourceText = sourceSentences.join(' ').toLowerCase();

  if (confidenceScore < 45 && !/thin|limited|safest version|do not want to guess/i.test(deliberated)) {
    deliberated = `${deliberated}\n\nI am keeping this cautious because the offline evidence is still limited.`;
  }

  if (sourceText && !sourceText.includes(topic.toLowerCase()) && confidenceScore < 40) {
    deliberated = `About ${topic}: ${deliberated}`.trim();
  }

  if (/\bdownload the [a-z\s-]+ pack\b/i.test(deliberated) && !new RegExp(`\\b${topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(deliberated)) {
    deliberated = `About ${topic}: ${deliberated}`.trim();
  }

  return deliberated.replace(/\n{3,}/g, '\n\n').trim();
}
