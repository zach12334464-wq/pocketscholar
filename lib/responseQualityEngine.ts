type ResponseQualityInput = {
  answer: string;
  topic: string;
  subject: string;
  query: string;
  confidenceScore: number;
};

function normalizeSentence(value: string) {
  return value
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s]/g, '')
    .trim();
}

function splitSections(text: string) {
  return text
    .split(/\n{2,}/)
    .map((section) => section.trim())
    .filter(Boolean);
}

function splitSentences(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function dedupeSections(sections: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const section of sections) {
    const normalized = normalizeSentence(section);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(section);
  }

  return result;
}

function dedupeSentences(text: string) {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const sentence of splitSentences(text)) {
    const normalized = normalizeSentence(sentence);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(sentence);
  }

  return result.join(' ');
}

function removeWeakFallbacks(text: string) {
  return splitSections(text)
    .filter(
      (section) =>
        !/sure[, ]+ask me a study question/i.test(section) &&
        !/just tell me what you need help with/i.test(section) &&
        !/ask me anything about your subjects or download a pack from library/i.test(section)
    )
    .join('\n\n')
    .trim();
}

function alignPackSuggestions(text: string, subject: string) {
  return text.replace(/download the [a-z\s-]+ pack/gi, `download the ${subject} pack`);
}

function ensureTopicGrounding(text: string, topic: string, confidenceScore: number) {
  if (!text.trim()) return text;
  const firstSentence = splitSentences(text)[0] ?? '';
  if (new RegExp(`\\b${topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(firstSentence)) {
    return text;
  }

  if (confidenceScore < 35) {
    return `Here is the safest answer I can give about ${topic}: ${text}`.trim();
  }

  return `About ${topic}: ${text}`.trim();
}

function tightenLowConfidence(text: string, topic: string, confidenceScore: number) {
  if (confidenceScore >= 35) return text;
  if (/i do not want to guess|i do not have enough|thin offline coverage/i.test(text)) {
    return text;
  }

  return `${text}\n\nI am keeping this answer cautious because my offline evidence for ${topic} is still limited.`.trim();
}

export function refineOfflineResponse(input: ResponseQualityInput) {
  let answer = input.answer.trim();
  if (!answer) return answer;

  answer = removeWeakFallbacks(answer);
  answer = alignPackSuggestions(answer, input.subject);
  answer = dedupeSections(splitSections(answer)).join('\n\n');
  answer = dedupeSentences(answer);
  answer = ensureTopicGrounding(answer, input.topic, input.confidenceScore);
  answer = tightenLowConfidence(answer, input.topic, input.confidenceScore);

  return answer.trim();
}
