import type { OfflineKnowledgeMatch, RelevantContent, SubjectPack } from './offlineContent';
import type { ParsedIntent, ReadingLevel } from './nlu';

type MicroTutorInput = {
  query: string;
  topic: string;
  subject: string;
  intent: ParsedIntent;
  readingLevel: ReadingLevel;
  packs: SubjectPack[];
  matches: OfflineKnowledgeMatch[];
  relevantContent: RelevantContent[];
  answer: string;
  confidenceScore: number;
};

type MicroTutorResult = {
  answer: string;
  relatedTopics: string[];
};

const PREREQUISITE_MAP: Record<string, string[]> = {
  fractions: ['division', 'multiplication'],
  decimals: ['fractions', 'place value'],
  percentages: ['fractions', 'decimals'],
  algebra: ['fractions', 'equations'],
  equations: ['algebra', 'variables'],
  photosynthesis: ['cells', 'chlorophyll'],
  respiration: ['cells', 'glucose'],
  electricity: ['current', 'voltage'],
  circuits: ['electricity', 'resistance'],
};

function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

function sentenceSplit(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function appendSection(answer: string, section: string) {
  if (!section.trim()) return answer.trim();
  return [answer.trim(), section.trim()].filter(Boolean).join('\n\n').trim();
}

function toSentenceCase(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function detectPrerequisites(topic: string, availableTopics: Set<string>) {
  const normalizedTopic = normalizeText(topic);
  const related = Object.entries(PREREQUISITE_MAP).find(([key]) => normalizedTopic.includes(key))?.[1] ?? [];
  const missing = related.filter((item) => !availableTopics.has(normalizeText(item)));
  return { related, missing };
}

function buildWorkedExample(topic: string, relevantContent: RelevantContent[], readingLevel: ReadingLevel) {
  const normalizedTopic = normalizeText(topic);
  const formulaFact = relevantContent.find((content) => /\bformula|equation|numerator|denominator|step|solve\b/i.test(content.sentence));
  if (!formulaFact && !/fractions|decimals|percentages|algebra|equation/.test(normalizedTopic)) {
    return '';
  }

  if (normalizedTopic.includes('fractions')) {
    return readingLevel === 'beginner'
      ? 'Worked example: If you have 3 out of 4 equal pieces, that is 3/4. The top number shows how many parts you have, and the bottom number shows how many equal parts there are in total.'
      : 'Worked example: A fraction such as 3/4 represents three selected parts out of four equal parts in the whole. The numerator identifies the selected parts, while the denominator identifies the total equal parts.';
  }

  if (normalizedTopic.includes('percent')) {
    return 'Worked example: 25% means 25 out of 100. That is the same as 25/100, which simplifies to 1/4.';
  }

  if (normalizedTopic.includes('algebra') || normalizedTopic.includes('equation')) {
    return 'Worked example: In x + 3 = 7, subtract 3 from both sides. That leaves x = 4.';
  }

  return formulaFact ? `Worked example: ${formulaFact.sentence}` : '';
}

function buildStepByStepCoach(
  topic: string,
  relevantContent: RelevantContent[],
  readingLevel: ReadingLevel,
  intent: ParsedIntent
) {
  const wantsGuidance =
    intent.intent === 'helpMe' ||
    intent.intent === 'howTo' ||
    intent.intent === 'formula' ||
    intent.sentiment === 'confused';

  if (!wantsGuidance) return '';

  const orderedFacts = uniqueStrings(
    relevantContent
      .filter((content) =>
        /\b(first|next|then|finally|step|process|works by|happens when|causes|results in|leads to|numerator|denominator|equation|solve)\b/i.test(
          content.sentence
        )
      )
      .sort((left, right) => right.score - left.score)
      .map((content) => content.sentence)
  ).slice(0, 3);

  if (orderedFacts.length === 0) return '';

  const intro =
    readingLevel === 'beginner'
      ? `Try ${topic} like this:`
      : `A clear way to work through ${topic} is:`;

  const steps = orderedFacts.map((fact, index) => `${index + 1}. ${toSentenceCase(fact)}`);
  return [intro, ...steps].join('\n');
}

function buildKeyTakeaway(topic: string, matches: OfflineKnowledgeMatch[], relevantContent: RelevantContent[]) {
  const directMatch = matches.find((match) => normalizeText(match.topicTitle) === normalizeText(topic));
  const sentence =
    relevantContent.find((content) => /\b(is|refers to|means|involves|uses|allows|helps)\b/i.test(content.sentence))?.sentence ||
    directMatch?.summary ||
    relevantContent[0]?.sentence ||
    '';

  if (!sentence) return '';
  return `Key idea to remember: ${sentence}`;
}

function buildMiniPractice(topic: string, readingLevel: ReadingLevel, intent: ParsedIntent) {
  if (intent.intent === 'summary' || intent.intent === 'conversation') return '';

  if (normalizeText(topic).includes('fraction')) {
    return readingLevel === 'beginner'
      ? 'Try this next: what does 2/5 tell you about the number of selected parts and the total equal parts?'
      : 'Try this next: explain why 2/5 and 4/10 represent the same amount.';
  }

  if (normalizeText(topic).includes('percent')) {
    return 'Try this next: convert 40% into a fraction and then into a decimal.';
  }

  if (normalizeText(topic).includes('algebra') || normalizeText(topic).includes('equation')) {
    return 'Try this next: solve x + 5 = 11 and describe each step you used.';
  }

  return readingLevel === 'beginner'
    ? `Try this next: say the main idea of ${topic} in your own words.`
    : `Try this next: explain ${topic} with one definition and one example from your own understanding.`;
}

function buildTopicBridge(topic: string, matches: OfflineKnowledgeMatch[], relatedTopics: string[]) {
  const nearbyTopic = matches
    .map((match) => match.topicTitle)
    .find((title) => normalizeText(title) !== normalizeText(topic));

  const bridgeTarget = relatedTopics[0] || nearbyTopic;
  if (!bridgeTarget) return '';

  return `This fits well with ${bridgeTarget}, so if you understand both together the topic will feel much easier.`;
}

function buildSelfCheck(topic: string, readingLevel: ReadingLevel) {
  return readingLevel === 'beginner'
    ? `Quick check: can you explain ${topic} in one short sentence?`
    : `Quick check: can you explain the key idea behind ${topic} in your own words?`;
}

function buildPrerequisiteNote(topic: string, subject: string, packs: SubjectPack[]) {
  const availableTopics = new Set(
    packs.flatMap((pack) => pack.topics.map((packTopic) => normalizeText(packTopic.title)))
  );
  const { related, missing } = detectPrerequisites(topic, availableTopics);
  if (related.length === 0) return { note: '', relatedTopics: [] as string[] };

  if (missing.length > 0) {
    return {
      note: `To understand ${topic} even better, it helps to know ${missing.slice(0, 2).join(' and ')} too.`,
      relatedTopics: related,
    };
  }

  return {
    note: `This topic connects closely to ${related.slice(0, 2).join(' and ')} in your downloaded packs.`,
    relatedTopics: related,
  };
}

function buildVerificationNote(answer: string, confidenceScore: number) {
  const answerSentences = sentenceSplit(answer);
  if (confidenceScore >= 70 || answerSentences.length <= 2) return '';
  return 'I am keeping this answer focused on the strongest points I could verify from your downloaded packs.';
}

export function runMicroTutorEngine(input: MicroTutorInput): MicroTutorResult {
  let answer = input.answer;

  const { note: prerequisiteNote, relatedTopics } = buildPrerequisiteNote(input.topic, input.subject, input.packs);
  const workedExample = buildWorkedExample(input.topic, input.relevantContent, input.readingLevel);
  const stepByStepCoach = buildStepByStepCoach(input.topic, input.relevantContent, input.readingLevel, input.intent);
  const keyTakeaway = buildKeyTakeaway(input.topic, input.matches, input.relevantContent);
  const topicBridge = buildTopicBridge(input.topic, input.matches, relatedTopics);
  const verificationNote = buildVerificationNote(answer, input.confidenceScore);
  const miniPractice = buildMiniPractice(input.topic, input.readingLevel, input.intent);

  if ((input.intent.intent === 'helpMe' || input.intent.intent === 'howTo' || input.intent.sentiment === 'confused') && workedExample) {
    answer = appendSection(answer, workedExample);
  }

  if (stepByStepCoach) {
    answer = appendSection(answer, stepByStepCoach);
  }

  if (prerequisiteNote) {
    answer = appendSection(answer, prerequisiteNote);
  }

  if (topicBridge && input.confidenceScore >= 45) {
    answer = appendSection(answer, topicBridge);
  }

  if (verificationNote) {
    answer = appendSection(answer, verificationNote);
  }

  if (keyTakeaway) {
    answer = appendSection(answer, keyTakeaway);
  }

  if (input.confidenceScore >= 35) {
    answer = appendSection(answer, buildSelfCheck(input.topic, input.readingLevel));
  }

  if (miniPractice && input.confidenceScore >= 45) {
    answer = appendSection(answer, miniPractice);
  }

  return {
    answer,
    relatedTopics,
  };
}
