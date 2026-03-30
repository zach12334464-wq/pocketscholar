import type { RelevantContent, SubjectPack } from './offlineContent';

type LocalLearningInput = {
  topic: string;
  subject: string;
  packs: SubjectPack[];
  relevantContent: RelevantContent[];
  memoryAnswer?: string;
  answer: string;
};

function splitSentences(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function sentenceStarts(sentences: string[]) {
  return sentences
    .map((sentence) => sentence.split(' ').slice(0, 2).join(' ').toLowerCase())
    .filter((value) => value.length > 3);
}

function pickCommonStarter(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) || 0) + 1);
  }

  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

function trimRepeatedStarter(answer: string, starter: string) {
  if (!starter) return answer;
  const sentences = splitSentences(answer);
  if (sentences.length < 2) return answer;

  const normalizedStarter = starter.toLowerCase();
  const cleaned = sentences.map((sentence, index) => {
    if (index === 0) return sentence;
    const currentStarter = sentence.split(' ').slice(0, 2).join(' ').toLowerCase();
    if (currentStarter === normalizedStarter) {
      return sentence.replace(/^\S+\s+\S+\s+/i, '');
    }
    return sentence;
  });

  return cleaned.join(' ').replace(/\s+/g, ' ').trim();
}

function collectTopicSentences(topic: string, packs: SubjectPack[]) {
  const normalizedTopic = topic.toLowerCase();
  return packs.flatMap((pack) =>
    pack.topics
      .filter((topicEntry) => topicEntry.title.toLowerCase().includes(normalizedTopic) || normalizedTopic.includes(topicEntry.title.toLowerCase()))
      .flatMap((topicEntry) => splitSentences(topicEntry.fullText || topicEntry.summary || ''))
  );
}

export function applyLocalLearningTone(input: LocalLearningInput) {
  const packSentences = collectTopicSentences(input.topic, input.packs).slice(0, 20);
  const relevantSentences = input.relevantContent.map((content) => content.sentence);
  const memorySentences = input.memoryAnswer ? splitSentences(input.memoryAnswer).slice(0, 3) : [];
  const starter = pickCommonStarter(sentenceStarts([...packSentences, ...relevantSentences, ...memorySentences]));

  let answer = trimRepeatedStarter(input.answer, starter);
  answer = answer.replace(/\bThis topic belongs to [^.]+\.\s*/i, '');
  answer = answer.replace(/\bI am staying centered on [^.]+\.\s*/i, '');
  answer = answer.replace(/\bI am going to keep this practical and easy to follow\.\s*/i, '');
  answer = answer.replace(/\bI am focusing on the cause and logic, not just a definition\.\s*/i, '');

  if (!new RegExp(`\\b${input.topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(answer.slice(0, 120))) {
    answer = `About ${input.topic}: ${answer}`.trim();
  }

  return answer.replace(/\s+/g, ' ').replace(/\n /g, '\n').trim();
}
