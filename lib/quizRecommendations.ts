export interface QuizQuestionLike {
  question: string;
  options: string[];
  answer: string;
}

export interface QuizRecommendation {
  topic: string;
  reason: string;
}

const STOP_WORDS = new Set([
  'about',
  'after',
  'again',
  'answer',
  'because',
  'before',
  'between',
  'choose',
  'correct',
  'does',
  'from',
  'have',
  'into',
  'many',
  'most',
  'next',
  'question',
  'should',
  'show',
  'that',
  'their',
  'there',
  'these',
  'they',
  'this',
  'topic',
  'under',
  'what',
  'when',
  'which',
  'with',
  'would',
  'your',
]);

function tokenize(value: string) {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 4 && !STOP_WORDS.has(part));
}

function toTitleCase(value: string) {
  return value.replace(/\b\w/g, (char) => char.toUpperCase());
}

export function buildQuizRecommendations(input: {
  quizTitle: string;
  questions: QuizQuestionLike[];
  answers: string[];
}) {
  const wrongEntries = input.questions
    .map((question, index) => ({
      question,
      selected: input.answers[index] || '',
      index,
    }))
    .filter((entry) => entry.selected && entry.selected !== entry.question.answer);

  if (wrongEntries.length === 0) {
    return [
      {
        topic: input.quizTitle,
        reason: 'You answered every question correctly, so a stronger next step is moving on to a harder quiz in this same area.',
      },
    ] satisfies QuizRecommendation[];
  }

  const keywordScores = new Map<string, number>();
  for (const entry of wrongEntries) {
    const keywords = tokenize(`${entry.question.question} ${entry.question.answer}`);
    for (const keyword of keywords.slice(0, 6)) {
      keywordScores.set(keyword, (keywordScores.get(keyword) || 0) + 1);
    }
  }

  const ranked = [...keywordScores.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 4);

  if (ranked.length === 0) {
    return [
      {
        topic: input.quizTitle,
        reason: 'The missed questions suggest reviewing the core ideas from this quiz before retaking it.',
      },
    ] satisfies QuizRecommendation[];
  }

  return ranked.map(([keyword]) => ({
    topic: toTitleCase(keyword),
    reason: `You missed at least one question tied to ${keyword}, so reviewing that idea next should raise your score fastest.`,
  })) satisfies QuizRecommendation[];
}
