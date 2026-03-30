type CriticInput = {
  question: string;
  topic: string;
  subject: string;
  answer: string;
  sourceSentences: string[];
  confidenceScore: number;
};

function splitSentences(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function critiqueOfflineAnswer(input: CriticInput) {
  const findings: string[] = [];
  const normalizedAnswer = normalize(input.answer);
  const normalizedQuestion = normalize(input.question);
  const normalizedTopic = normalize(input.topic);

  if (!normalizedAnswer.includes(normalizedTopic) && input.confidenceScore < 45) {
    findings.push('topic_grounding');
  }

  if (/\bsure ask me a study question\b/i.test(input.answer) || /\bjust tell me what you need help with\b/i.test(input.answer)) {
    findings.push('generic_fallback');
  }

  const answerSentences = splitSentences(input.answer);
  const repeated = answerSentences.some((sentence, index) =>
    index > 0 && normalize(sentence) === normalize(answerSentences[index - 1] || '')
  );
  if (repeated) {
    findings.push('repetition');
  }

  if (/\b(download the .+ pack)\b/i.test(input.answer) && input.confidenceScore >= 55) {
    findings.push('too_much_fallback');
  }

  if (/\b(why|how|compare|difference|example)\b/.test(normalizedQuestion) && answerSentences.length < 2) {
    findings.push('too_thin');
  }

  let revised = input.answer.trim();

  if (findings.includes('generic_fallback')) {
    revised = revised
      .replace(/\b[Ss]ure[, ]+ask me a study question[^.\n!?]*[.!?]?/g, '')
      .replace(/\b[Jj]ust tell me what you need help with[^.\n!?]*[.!?]?/g, '')
      .trim();
  }

  if (findings.includes('topic_grounding')) {
    revised = `About ${input.topic}: ${revised}`.trim();
  }

  if (findings.includes('too_thin') && input.sourceSentences[0]) {
    revised = `${revised}\n\nStrongest evidence I found: ${input.sourceSentences[0]}`.trim();
  }

  return {
    answer: revised.replace(/\n{3,}/g, '\n\n').trim(),
    findings,
    blocked: findings.includes('too_much_fallback') && input.sourceSentences.length > 0,
  };
}
