import AsyncStorage from '@react-native-async-storage/async-storage';

export interface GenerationRequest {
  topic: string;
  subject: string;
  type:
    | 'essay'
    | 'paragraph'
    | 'poem'
    | 'speech'
    | 'essayPlan'
    | 'haiku'
    | 'sonnet'
    | 'acrostic'
    | 'freeverse'
    | 'persuasive'
    | 'descriptive'
    | 'narrative'
    | 'comparative'
    | 'summary'
    | 'analytical';
  wordLimit: number | null;
  tone: 'formal' | 'casual' | 'persuasive' | 'descriptive' | 'analytical' | 'simple';
  style: 'academic' | 'journalistic' | 'literary' | 'simple';
  stanzaCount?: number;
}

export interface GenerationResult {
  text: string;
  wordCount: number;
  type: string;
  topic: string;
  generationId: string;
}

export interface StoredGeneratedText extends GenerationResult {
  subject: string;
  tone: GenerationRequest['tone'];
  style: GenerationRequest['style'];
  savedAt: string;
}

type PackLike = {
  label?: string;
  topics?: Array<{
    title?: string;
    content?: string;
    fullText?: string;
  }>;
};

const GENERATED_TEXTS_KEY = 'generated_texts';

const SYNONYM_LIBRARY: Record<string, string[]> = {
  important: ['significant', 'crucial', 'essential', 'vital', 'fundamental', 'key', 'critical'],
  shows: ['demonstrates', 'illustrates', 'reveals', 'indicates', 'highlights', 'exhibits'],
  uses: ['utilizes', 'employs', 'applies', 'incorporates', 'leverages'],
  makes: ['creates', 'produces', 'generates', 'forms', 'develops', 'establishes'],
  helps: ['assists', 'enables', 'supports', 'facilitates', 'aids', 'contributes to'],
  big: ['substantial', 'significant', 'considerable', 'extensive', 'major'],
  small: ['minor', 'minimal', 'limited', 'modest', 'slight'],
  good: ['effective', 'beneficial', 'advantageous', 'favorable', 'positive'],
  bad: ['detrimental', 'harmful', 'adverse', 'negative', 'unfavorable'],
  many: ['numerous', 'various', 'multiple', 'several', 'a wide range of'],
  because: ['since', 'as', 'due to the fact that', 'given that', 'owing to'],
  also: ['furthermore', 'additionally', 'moreover', 'in addition', 'as well as'],
  but: ['however', 'nevertheless', 'on the other hand', 'yet', 'conversely'],
  so: ['therefore', 'consequently', 'as a result', 'thus', 'hence'],
  very: ['extremely', 'particularly', 'especially', 'remarkably', 'notably'],
  different: ['distinct', 'varied', 'diverse', 'unique', 'contrasting'],
  same: ['identical', 'similar', 'equivalent', 'comparable', 'uniform'],
  about: ['regarding', 'concerning', 'relating to', 'pertaining to', 'with respect to'],
  found: ['discovered', 'identified', 'observed', 'detected', 'established'],
  called: ['known as', 'referred to as', 'termed', 'designated as', 'named'],
};

const TRANSITIONS = {
  addingInfo: ['Furthermore,', 'Additionally,', 'Moreover,', 'In addition to this,', 'Building on this,', 'Equally important,', 'Another key point is that'],
  contrasting: ['However,', 'On the other hand,', 'Nevertheless,', 'In contrast,', 'Despite this,', 'Conversely,', 'Yet'],
  causation: ['As a result,', 'Consequently,', 'Therefore,', 'This leads to', 'Because of this,', 'Thus,', 'For this reason,'],
  examples: ['For instance,', 'To illustrate,', 'A clear example of this is', 'This can be seen in', 'As demonstrated by', 'To put this into perspective,'],
  concluding: ['In conclusion,', 'To summarize,', 'Ultimately,', 'In summary,', 'Taking everything into account,', 'All things considered,', 'To bring this together,'],
  introducing: ['To begin with,', 'First and foremost,', 'At its core,', 'To understand this topic,', 'When examining', 'Central to this subject is'],
  paragraph: ['Moving forward,', 'Turning now to', 'Another aspect worth considering is', 'Equally significant is', 'This brings us to', 'Closely related to this is'],
} as const;

const HOOK_TYPES: Array<'question' | 'fact' | 'statement'> = ['question', 'fact', 'statement'];

let lastHookType = 0;
const usedSynonyms: Record<string, number> = {};

export async function generateText(
  request: GenerationRequest,
  downloadedPacks: PackLike[]
): Promise<GenerationResult> {
  const relevantContent = findRelevantContent(request.topic, downloadedPacks);
  const facts = extractAndRandomizeFacts(request.topic, relevantContent, 20);

  if (facts.length === 0) {
    return {
      text: `I do not have enough content about ${request.topic} to generate text. Please download the relevant subject pack from Library first.`,
      wordCount: 0,
      type: request.type,
      topic: request.topic,
      generationId: Date.now().toString(),
    };
  }

  let generatedText = '';
  switch (request.type) {
    case 'essay':
    case 'persuasive':
    case 'analytical':
      generatedText = generateEssay(request.topic, facts, request.tone, request.style, request.wordLimit);
      break;
    case 'paragraph':
    case 'descriptive':
    case 'narrative':
      generatedText = generateParagraph(request.topic, facts, request.tone, request.wordLimit);
      break;
    case 'speech':
      generatedText = generateSpeech(request.topic, facts, request.tone, request.wordLimit);
      break;
    case 'essayPlan':
      generatedText = generateEssayPlan(request.topic, facts);
      break;
    case 'haiku':
      generatedText = generateHaiku(request.topic, facts);
      break;
    case 'poem':
      generatedText = generateRhymingPoem(request.topic, facts, request.stanzaCount || 2);
      break;
    case 'freeverse':
      generatedText = generateFreeVerse(request.topic, facts);
      break;
    case 'sonnet':
      generatedText = generateSonnet(request.topic, facts);
      break;
    case 'acrostic':
      generatedText = generateAcrostic(request.topic, facts);
      break;
    case 'summary':
      generatedText = generateParagraph(request.topic, facts.slice(0, 5), 'simple', request.wordLimit || 100);
      break;
    case 'comparative':
      generatedText = generateEssay(request.topic, facts, 'analytical', request.style, request.wordLimit);
      break;
    default:
      generatedText = generateParagraph(request.topic, facts, request.tone, request.wordLimit);
      break;
  }

  const result: GenerationResult = {
    text: generatedText,
    wordCount: countWords(generatedText),
    type: request.type,
    topic: request.topic,
    generationId: Date.now().toString(),
  };

  await saveGeneratedText(request, result);
  return result;
}

export async function getStoredGeneratedTexts(): Promise<StoredGeneratedText[]> {
  const raw = await AsyncStorage.getItem(GENERATED_TEXTS_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as StoredGeneratedText[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function clearStoredGeneratedTexts() {
  await AsyncStorage.removeItem(GENERATED_TEXTS_KEY);
}

async function saveGeneratedText(request: GenerationRequest, result: GenerationResult) {
  const existing = await getStoredGeneratedTexts();
  const nextItem: StoredGeneratedText = {
    ...result,
    subject: request.subject,
    tone: request.tone,
    style: request.style,
    savedAt: new Date().toISOString(),
  };
  const updated = [nextItem, ...existing].slice(0, 50);
  await AsyncStorage.setItem(GENERATED_TEXTS_KEY, JSON.stringify(updated));
}

export function extractAndRandomizeFacts(topic: string, content: string, count: number): string[] {
  const sentences = content.match(/[^.!?]+[.!?]+/g) || [];
  const cleaned = sentences
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 40 && sentence.length < 300)
    .filter(
      (sentence) =>
        !sentence.startsWith('Overview:') &&
        !sentence.startsWith('Lesson:') &&
        !sentence.startsWith('Detailed Reference:') &&
        !sentence.startsWith('Textbook:')
    );

  const scored = cleaned.map((sentence) => ({
    sentence,
    score: scoreSentenceRelevance(sentence, topic),
    category: categorizeSentence(sentence),
  }));

  const sortByScore = (category: string) =>
    scored
      .filter((item) => item.category === category)
      .sort((left, right) => right.score - left.score)
      .map((item) => item.sentence);

  const definitions = sortByScore('definition');
  const processes = sortByScore('process');
  const examples = sortByScore('example');
  const facts = sortByScore('fact');
  const applications = sortByScore('application');
  const descriptions = sortByScore('description');

  const selected = [
    ...shuffle(definitions).slice(0, 2),
    ...shuffle(processes).slice(0, 3),
    ...shuffle(examples).slice(0, 2),
    ...shuffle(facts).slice(0, 3),
    ...shuffle(applications).slice(0, 2),
    ...shuffle(descriptions).slice(0, 2),
  ];

  return shuffle(Array.from(new Set(selected))).slice(0, count);
}

export function categorizeSentence(sentence: string): string {
  const lower = sentence.toLowerCase();
  if (lower.includes('is defined') || lower.includes('refers to') || lower.includes('is a type') || lower.includes('is the')) return 'definition';
  if (lower.includes('process') || lower.includes('when') || lower.includes('causes') || lower.includes('results in') || lower.includes('leads to')) return 'process';
  if (lower.includes('for example') || lower.includes('such as') || lower.includes('for instance') || lower.includes('including')) return 'example';
  if (/\d{4}/.test(lower) || lower.includes('discovered') || lower.includes('invented') || lower.includes('first')) return 'fact';
  if (lower.includes('used in') || lower.includes('application') || lower.includes('important') || lower.includes('essential')) return 'application';
  return 'description';
}

export function elevateVocabulary(text: string): string {
  let elevated = text;
  for (const [word, synonyms] of Object.entries(SYNONYM_LIBRARY)) {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    if (regex.test(elevated)) {
      const index = (usedSynonyms[word] || 0) % synonyms.length;
      elevated = elevated.replace(regex, synonyms[index]);
      usedSynonyms[word] = (usedSynonyms[word] || 0) + 1;
    }
  }
  return elevated;
}

export function countSyllables(word: string): number {
  let normalized = word.toLowerCase().replace(/[^a-z]/g, '');
  if (normalized.length <= 3) return 1;
  normalized = normalized.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '');
  normalized = normalized.replace(/^y/, '');
  const matches = normalized.match(/[aeiouy]{1,2}/g);
  return matches ? matches.length : 1;
}

export function countSyllablesInLine(line: string): number {
  return line.split(' ').reduce((total, word) => total + countSyllables(word), 0);
}

export function adjustLineToSyllables(words: string[], targetSyllables: number): string {
  let line = '';
  let syllableCount = 0;

  for (const word of words) {
    const wordSyllables = countSyllables(word);
    if (syllableCount + wordSyllables <= targetSyllables) {
      line += `${line ? ' ' : ''}${word}`;
      syllableCount += wordSyllables;
    }
    if (syllableCount >= targetSyllables) break;
  }

  return line.trim();
}

export function getWordEnding(word: string): string {
  const normalized = word.toLowerCase().replace(/[^a-z]/g, '');
  if (normalized.length <= 2) return normalized;
  if (normalized.endsWith('ing')) return 'ing';
  if (normalized.endsWith('tion')) return 'tion';
  if (normalized.endsWith('ness')) return 'ness';
  if (normalized.endsWith('ment')) return 'ment';
  if (normalized.endsWith('ity')) return 'ity';
  if (normalized.endsWith('ous')) return 'ous';
  if (normalized.endsWith('ive')) return 'ive';
  if (normalized.endsWith('ance')) return 'ance';
  if (normalized.endsWith('ence')) return 'ence';
  if (normalized.endsWith('al')) return 'al';
  if (normalized.endsWith('ic')) return 'ic';
  return normalized.slice(-3);
}

export function findRhymingWords(targetWord: string, wordPool: string[]): string[] {
  const targetEnding = getWordEnding(targetWord);
  return wordPool.filter((word) => word.toLowerCase() !== targetWord.toLowerCase() && getWordEnding(word) === targetEnding);
}

export function extractWordPool(facts: string[]): string[] {
  const words = facts.join(' ').split(/\s+/).map((word) => word.replace(/[^a-zA-Z]/g, ''));
  return Array.from(new Set(words.filter((word) => word.length > 4)));
}

export function getTransition(type: keyof typeof TRANSITIONS, usedTransitions: Set<string>): string {
  const options = TRANSITIONS[type].filter((transition) => !usedTransitions.has(transition));
  if (options.length === 0) return TRANSITIONS[type][0];
  const chosen = options[Math.floor(Math.random() * options.length)];
  usedTransitions.add(chosen);
  return chosen;
}

export function generateHook(topic: string, facts: string[], hookType: 'question' | 'fact' | 'statement'): string {
  if (hookType === 'question') {
    const questions = [
      `Have you ever wondered what makes ${topic} so fundamental to our understanding of the world?`,
      `What would happen if we lived in a world without ${topic}?`,
      `Why is ${topic} considered one of the most important concepts in ${detectSubjectFromTopic(topic)}?`,
      `How much do you really know about ${topic} and its impact on everyday life?`,
    ];
    return questions[Math.floor(Math.random() * questions.length)];
  }

  if (hookType === 'fact') {
    const factSentence = facts.find((fact) => /\d+/.test(fact) || /\bdiscovered|first\b/i.test(fact)) || facts[0];
    return factSentence ? `A remarkable fact about ${topic}: ${lowercaseStart(factSentence)}` : '';
  }

  const statements = [
    `${topic} stands as one of the most significant concepts in modern study.`,
    `Few subjects in ${detectSubjectFromTopic(topic)} are as fascinating and important as ${topic}.`,
    `The study of ${topic} reveals fundamental truths about the world around us.`,
    `Understanding ${topic} is essential for any serious student of ${detectSubjectFromTopic(topic)}.`,
  ];
  return statements[Math.floor(Math.random() * statements.length)];
}

export function getNextHookType(): 'question' | 'fact' | 'statement' {
  const type = HOOK_TYPES[lastHookType % HOOK_TYPES.length];
  lastHookType += 1;
  return type;
}

export function generateEssay(
  topic: string,
  facts: string[],
  tone: string,
  style: string,
  wordLimit: number | null
): string {
  const usedTransitions = new Set<string>();
  const targetWords = wordLimit || 400;
  const hookType = getNextHookType();
  const hook = generateHook(topic, facts, hookType);
  const definition = facts.find((fact) => /\b(is|refers)\b/i.test(fact)) || facts[0];
  const thesis = buildThesis(topic, tone, style);
  const introduction = `${hook} ${definition} ${thesis}`;

  const whatFacts = withFallbackFacts(topic, facts.filter((fact) => ['definition', 'description'].includes(categorizeSentence(fact))).slice(0, 3), [
    `${topic} can be understood by examining its defining qualities and central structure.`,
  ]);
  const body1Topic = `${getTransition('introducing', usedTransitions)} ${topic} can be understood through its core characteristics.`;
  const body1Content = whatFacts.map((fact, index) => (index === 0 ? fact : `${getTransition('addingInfo', usedTransitions)} ${lowercaseStart(fact)}`)).join(' ');
  const body1Closing = `${getTransition('causation', usedTransitions)} these characteristics define the fundamental nature of ${topic}.`;
  const body1 = `${body1Topic} ${body1Content} ${body1Closing}`;

  const processFacts = withFallbackFacts(topic, facts.filter((fact) => ['process', 'fact'].includes(categorizeSentence(fact))).slice(0, 3), [
    `Studying ${topic} reveals linked stages, causes, and effects that shape how it operates.`,
  ]);
  const body2Topic = `${getTransition('paragraph', usedTransitions)} understanding how ${topic} functions reveals its deeper complexity.`;
  const body2Content = processFacts.map((fact, index) => (index === 0 ? fact : `${getTransition('addingInfo', usedTransitions)} ${lowercaseStart(fact)}`)).join(' ');
  const body2Closing = `${getTransition('contrasting', usedTransitions)} this complexity is what makes ${topic} such a rich area of study.`;
  const body2 = `${body2Topic} ${body2Content} ${body2Closing}`;

  const applicationFacts = withFallbackFacts(topic, facts.filter((fact) => ['application', 'example'].includes(categorizeSentence(fact))).slice(0, 3), [
    `${topic} has practical value because it influences real situations, decisions, and deeper understanding.`,
  ]);
  const body3Topic = `${getTransition('paragraph', usedTransitions)} the significance of ${topic} extends far beyond theoretical knowledge.`;
  const body3Content = applicationFacts.map((fact, index) => (index === 0 ? fact : `${getTransition('examples', usedTransitions)} ${lowercaseStart(fact)}`)).join(' ');
  const body3Closing = `${getTransition('causation', usedTransitions)} the practical applications of ${topic} demonstrate its real world value.`;
  const body3 = `${body3Topic} ${body3Content} ${body3Closing}`;

  const conclusionOpening = getTransition('concluding', usedTransitions);
  const restatement = `${topic} is a subject of considerable importance that encompasses definition, function and application.`;
  const synthesis = `Through examining its core characteristics, operational mechanisms and practical significance, we gain a comprehensive understanding of why ${topic} deserves careful study.`;
  const finalThought = `As our understanding of ${topic} continues to develop, its relevance to ${detectSubjectFromTopic(topic)} and beyond will only continue to grow.`;
  const conclusion = `${conclusionOpening} ${restatement} ${synthesis} ${finalThought}`;

  let essay = `${introduction}\n\n${body1}\n\n${body2}\n\n${body3}\n\n${conclusion}`;
  essay = adaptToneAndStyle(essay, tone, style);
  essay = elevateVocabulary(essay);
  return enforceWordLimit(essay, targetWords);
}

export function generateParagraph(
  topic: string,
  facts: string[],
  tone: string,
  wordLimit: number | null
): string {
  const usedTransitions = new Set<string>();
  const targetWords = wordLimit || 100;
  const topicSentence = `${capitalize(topic)} is a concept that plays a significant role in ${detectSubjectFromTopic(topic)}.`;
  const supporting = withFallbackFacts(topic, facts.slice(0, 3), [`${topic} influences understanding by connecting key ideas, processes, and outcomes.`])
    .map((fact, index) => (index === 0 ? fact : `${getTransition('addingInfo', usedTransitions)} ${lowercaseStart(fact)}`))
    .join(' ');
  const closing = `${getTransition('causation', usedTransitions)} ${topic} remains an important area of study with wide reaching implications.`;
  let paragraph = `${topicSentence} ${supporting} ${closing}`;
  paragraph = adaptToneAndStyle(paragraph, tone, 'simple');
  paragraph = elevateVocabulary(paragraph);
  return enforceWordLimit(paragraph, targetWords);
}

export function generateSpeech(
  topic: string,
  facts: string[],
  tone: string,
  wordLimit: number | null
): string {
  const targetWords = wordLimit || 250;
  const hook = generateHook(topic, facts, 'statement');
  const coreFacts = withFallbackFacts(
    topic,
    facts.slice(0, 4),
    [`${topic} matters because it shapes understanding, action, and deeper learning.`]
  );

  const introduction = `${hook} Today I want to speak about ${topic} and why it deserves our attention.`;
  const body = [
    `First, ${lowercaseStart(coreFacts[0] || `${topic} is an important topic in ${detectSubjectFromTopic(topic)}.`)}`,
    coreFacts[1] ? `Next, ${lowercaseStart(coreFacts[1])}` : '',
    coreFacts[2] ? `It is also important to remember that ${lowercaseStart(coreFacts[2])}` : '',
    coreFacts[3] ? `Finally, ${lowercaseStart(coreFacts[3])}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const conclusion =
    tone === 'persuasive'
      ? `So let us take ${topic} seriously, keep learning about it, and use that knowledge with confidence. Thank you.`
      : `In closing, ${topic} is worth studying because it helps us think clearly, understand more, and apply knowledge well. Thank you.`;

  let speech = `${introduction}\n\n${body}\n\n${conclusion}`;
  speech = adaptToneAndStyle(speech, tone, 'journalistic');
  speech = elevateVocabulary(speech);
  return enforceWordLimit(speech, targetWords);
}

export function generateEssayPlan(topic: string, facts: string[]): string {
  const coreFacts = withFallbackFacts(
    topic,
    facts.slice(0, 5),
    [
      `${topic} can be defined through its central meaning and purpose.`,
      `${topic} works through linked causes, processes, or stages.`,
      `${topic} matters because it has practical value and wider significance.`,
    ]
  );

  return [
    `Essay Plan: ${capitalize(topic)}`,
    `Introduction: Define ${topic} and introduce the main focus of the essay.`,
    `Body Paragraph 1: Explain what ${topic} is.`,
    `Support: ${coreFacts[0]}`,
    `Body Paragraph 2: Explain how ${topic} works or develops.`,
    `Support: ${coreFacts[1] || `Describe the main process or structure linked to ${topic}.`}`,
    `Body Paragraph 3: Explain why ${topic} matters.`,
    `Support: ${coreFacts[2] || `Show the importance or application of ${topic}.`}`,
    `Optional example: ${coreFacts[3] || `Add one clear example connected to ${topic}.`}`,
    `Conclusion: Restate the main idea and show why ${topic} deserves careful attention.`,
  ].join('\n');
}

export function generateHaiku(topic: string, facts: string[]): string {
  const words = [topic, ...extractWordPool(facts).map((word) => word.toLowerCase())];
  const line1 = finalizeSyllableLine(adjustLineToSyllables(words, 5), topic);
  const line2 = finalizeSyllableLine(adjustLineToSyllables(words.slice(2), 7), `${topic} unfolds`);
  const line3 = finalizeSyllableLine(adjustLineToSyllables(words.slice(4), 5), `quiet ${topic}`);
  return `${line1}\n${line2}\n${line3}`;
}

export function generateRhymingPoem(topic: string, facts: string[], stanzaCount: number): string {
  const wordPool = extractWordPool(facts);
  const stanzas: string[] = [];
  for (let stanzaIndex = 0; stanzaIndex < stanzaCount; stanzaIndex += 1) {
    const stanzaFacts = facts.slice(stanzaIndex * 2, stanzaIndex * 2 + 2);
    if (stanzaFacts.length === 0) break;
    const keyWords = extractWordPool(stanzaFacts);
    const rhymeWord = keyWords[Math.floor(Math.random() * Math.max(keyWords.length, 1))] || 'more';
    const rhymingPartner = findRhymingWords(rhymeWord, wordPool)[0] || 'more';
    const line1 = buildPoetryLine(stanzaFacts[0] || `${topic} holds the key`, 8);
    const line2 = buildPoetryLineEndingWith(rhymeWord, stanzaFacts[0] || topic, 8);
    const line3 = buildPoetryLine(stanzaFacts[1] || `understanding ${topic} helps us see`, 8);
    const line4 = buildPoetryLineEndingWith(rhymingPartner, stanzaFacts[1] || topic, 8);
    stanzas.push(`${line1}\n${line2}\n${line3}\n${line4}`);
  }
  return stanzas.join('\n\n');
}

export function generateFreeVerse(topic: string, facts: string[]): string {
  const lines = facts.slice(0, 6).map((fact) => {
    const words = fact.split(' ');
    if (words.length > 8) {
      const midPoint = Math.floor(words.length / 2);
      return `${words.slice(0, midPoint).join(' ')}\n${words.slice(midPoint).join(' ')}`;
    }
    return fact;
  });
  return lines.join('\n');
}

export function generateAcrostic(topic: string, facts: string[]): string {
  const letters = topic.toUpperCase().replace(/[^A-Z]/g, '').split('');
  const wordPool = extractWordPool(facts);
  const safeFacts = facts.length > 0 ? facts : [`${topic} is remarkable`];
  const lines = letters.map((letter, index) => {
    const fact = safeFacts[index % safeFacts.length];
    const words = fact.split(' ');
    const startingWord = wordPool.find((word) => word.toUpperCase().startsWith(letter)) || letter;
    return `${letter} - ${startingWord}: ${words.slice(0, 5).join(' ')}`;
  });
  return lines.join('\n');
}

export function generateSonnet(topic: string, facts: string[]): string {
  const lines: string[] = [];
  const safeFacts = facts.length > 0 ? facts : [`${topic} reveals its truth`];
  for (let index = 0; index < 12; index += 1) {
    const fact = safeFacts[index % safeFacts.length];
    lines.push(buildPoetryLine(fact, 10));
  }
  lines.push(`Yet ${topic} transcends all simple thought,`);
  lines.push('And deeper meaning must be sought.');
  return [lines.slice(0, 4).join('\n'), lines.slice(4, 8).join('\n'), lines.slice(8, 12).join('\n'), lines.slice(12).join('\n')].join('\n\n');
}

export function buildPoetryLine(source: string, targetWords: number): string {
  return source
    .split(' ')
    .filter((word) => word.length > 0)
    .slice(0, targetWords)
    .join(' ');
}

export function buildPoetryLineEndingWith(endWord: string, source: string, targetWords: number): string {
  const words = source
    .split(' ')
    .filter((word) => word.length > 0)
    .slice(0, Math.max(targetWords - 1, 1));
  return `${words.join(' ')} ${endWord}`.trim();
}

export function enforceWordLimit(text: string, targetWords: number): string {
  const words = text.split(/\s+/);
  if (words.length <= targetWords * 1.1) return text;
  const paragraphs = text.split('\n\n');
  if (paragraphs.length <= 2) return words.slice(0, targetWords).join(' ');

  let currentCount = 0;
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    const paraWords = paragraph.split(/\s+/);
    if (currentCount + paraWords.length <= targetWords) {
      result.push(paragraph);
      currentCount += paraWords.length;
    } else {
      const remaining = targetWords - currentCount;
      if (remaining > 20) {
        result.push(paraWords.slice(0, remaining).join(' '));
      }
      break;
    }
  }
  return result.join('\n\n');
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => word.length > 0).length;
}

export function findRelevantContent(topic: string, packs: PackLike[]): string {
  let combined = '';
  for (const pack of packs) {
    for (const item of pack.topics || []) {
      if ((item.title || '').toLowerCase().includes(topic.toLowerCase()) || topic.toLowerCase().includes((item.title || '').toLowerCase())) {
        combined += `${item.fullText || item.content || ''} `;
      }
    }
  }

  if (!combined) {
    for (const pack of packs) {
      for (const item of pack.topics || []) {
        const content = (item.fullText || item.content || '').toLowerCase();
        if (content.includes(topic.toLowerCase())) {
          combined += `${item.fullText || item.content || ''} `;
        }
      }
    }
  }

  return combined.trim();
}

export function detectSubjectFromTopic(topic: string): string {
  const topicLower = topic.toLowerCase();
  if (['photosynthesis', 'respiration', 'dna', 'cells', 'genetics', 'evolution'].some((term) => topicLower.includes(term))) return 'Biology';
  if (['algebra', 'calculus', 'geometry', 'trigonometry', 'fractions', 'statistics'].some((term) => topicLower.includes(term))) return 'Mathematics';
  if (['electricity', 'gravity', 'forces', 'motion', 'waves', 'nuclear'].some((term) => topicLower.includes(term))) return 'Physics';
  if (['atoms', 'reactions', 'acids', 'periodic', 'bonds', 'organic'].some((term) => topicLower.includes(term))) return 'Chemistry';
  if (['world war', 'revolution', 'empire', 'slavery', 'colonialism', 'independence'].some((term) => topicLower.includes(term))) return 'History';
  if (['climate', 'population', 'rivers', 'earthquakes', 'continents', 'migration'].some((term) => topicLower.includes(term))) return 'Geography';
  if (['supply', 'demand', 'inflation', 'gdp', 'trade', 'fiscal'].some((term) => topicLower.includes(term))) return 'Economics';
  if (['algorithm', 'programming', 'database', 'network', 'binary', 'cybersecurity'].some((term) => topicLower.includes(term))) return 'Computer Science';
  if (['grammar', 'essay', 'poetry', 'nouns', 'verbs', 'comprehension'].some((term) => topicLower.includes(term))) return 'English';
  return 'your subject';
}

export function scoreSentenceRelevance(sentence: string, topic: string): number {
  const topicWords = topic.toLowerCase().split(' ').filter(Boolean);
  const sentenceLower = sentence.toLowerCase();
  return topicWords.reduce((score, word) => score + (sentenceLower.includes(word) ? 2 : 0), 0);
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function lowercaseStart(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

function capitalize(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function finalizeSyllableLine(line: string, fallback: string): string {
  const trimmed = line.trim();
  if (!trimmed) return fallback;
  return trimmed;
}

function buildThesis(topic: string, tone: string, style: string): string {
  if (tone === 'persuasive') {
    return `This essay will argue that ${topic} deserves close attention because of its lasting influence and practical importance.`;
  }
  if (style === 'journalistic') {
    return `This piece examines what ${topic} is, how it works, and why it continues to matter in everyday learning.`;
  }
  return `This essay will explore the key aspects of ${topic}, examining what it is, how it works, and why it matters.`;
}

function adaptToneAndStyle(text: string, tone: string, style: string): string {
  let result = text;
  if (tone === 'simple') {
    result = result.replace(/\bconsiderable\b/gi, 'clear').replace(/\bcomprehensive\b/gi, 'strong');
  }
  if (tone === 'casual') {
    result = result.replace(/This essay will/gi, 'This piece will');
  }
  if (style === 'literary') {
    result = result.replace(/\bimportant\b/gi, 'profound');
  }
  if (style === 'academic') {
    result = result.replace(/\breal world\b/gi, 'practical');
  }
  return result;
}

function withFallbackFacts(topic: string, facts: string[], fallback: string[]): string[] {
  return facts.length > 0 ? facts : fallback.map((entry) => entry.replace(/\{topic\}/g, topic));
}
