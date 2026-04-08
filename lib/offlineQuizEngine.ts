import { generateWithOnDeviceMiniModel } from './onDeviceMiniModel';

export interface OfflineQuizQuestion {
  question: string;
  options: string[];
  answer: string;
}

function splitSentences(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 30);
}

function clampSentence(text: string, maxChars = 140) {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }

  return `${trimmed.slice(0, maxChars - 3).trim()}...`;
}

function buildFallbackQuestion(topic: string, sentence: string, index: number): OfflineQuizQuestion {
  const correct = clampSentence(sentence);
  const distractors = [
    `It mainly says ${topic} has no important real-world use.`,
    `It says ${topic} can only be understood online.`,
    `It claims there is not enough saved study material to describe ${topic}.`,
  ];

  const rotation = index % 4;
  const options = [...distractors];
  options.splice(rotation, 0, correct);

  return {
    question: `Which statement is supported by your saved study material about ${topic}?`,
    options,
    answer: correct,
  };
}

function buildFallbackQuestions(topic: string, numQuestions: number, context: string): OfflineQuizQuestion[] {
  const candidates = splitSentences(context).slice(0, Math.max(numQuestions, 3));

  if (candidates.length === 0) {
    return [
      {
        question: `Which statement best matches the saved study material about ${topic}?`,
        options: [
          `The saved material mentions ${topic} and can be reviewed again after more notes are added.`,
          `${topic} has no study value at all.`,
          `${topic} cannot be discussed without internet access.`,
          `There is no topic called ${topic}.`,
        ],
        answer: `The saved material mentions ${topic} and can be reviewed again after more notes are added.`,
      },
    ];
  }

  return candidates.slice(0, numQuestions).map((sentence, index) => buildFallbackQuestion(topic, sentence, index));
}

function isQuestion(value: unknown): value is OfflineQuizQuestion {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as OfflineQuizQuestion;
  return (
    typeof candidate.question === 'string' &&
    Array.isArray(candidate.options) &&
    candidate.options.length === 4 &&
    candidate.options.every((option) => typeof option === 'string' && option.trim().length > 0) &&
    typeof candidate.answer === 'string' &&
    candidate.options.includes(candidate.answer)
  );
}

function parseQuestions(raw: string) {
  const cleaned = raw.replace(/```json|```/g, '').trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  const payload = match ? match[0] : cleaned;
  const parsed = JSON.parse(payload);
  if (!Array.isArray(parsed)) {
    throw new Error('Quiz response was not a JSON array.');
  }
  const questions = parsed.filter(isQuestion);
  if (questions.length === 0) {
    throw new Error('Quiz response did not include valid questions.');
  }
  return questions;
}

export async function generateOfflineQuizQuestions(input: {
  topic: string;
  numQuestions: number;
  context: string;
  memoryContext?: string;
}) {
  const result = await generateWithOnDeviceMiniModel({
    systemPrompt:
      'You are PocketScholar Mini Lite running on-device. Return ONLY valid JSON. Output a JSON array where each item has question, options, and answer. Each options array must contain exactly 4 strings, and answer must exactly match one option. Use only the provided local study context. Use learner memory only to tune difficulty emphasis.',
    userPrompt: `Topic: ${input.topic}\nQuestions needed: ${input.numQuestions}\n\nLearner memory:\n${input.memoryContext || 'No learner memory available.'}\n\nLocal study context:\n${input.context}\n\nCreate ${input.numQuestions} multiple-choice quiz questions in JSON only.`,
    maxTokens: 700,
    temperature: 0.25,
  });

  if (!result.ok) {
    return {
      ok: true as const,
      detail: `${result.detail} PocketScholar used saved study context to build a fallback quiz.`,
      questions: buildFallbackQuestions(input.topic, input.numQuestions, input.context),
    };
  }

  try {
    return {
      ok: true as const,
      detail: result.detail,
      questions: parseQuestions(result.text),
    };
  } catch {
    return {
      ok: true as const,
      detail: 'PocketScholar used saved study context to build a fallback quiz.',
      questions: buildFallbackQuestions(input.topic, input.numQuestions, input.context),
    };
  }
}
