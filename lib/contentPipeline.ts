export interface ProcessedSentence {
  sentence: string;
  category: string;
  keywords: string[];
  complexity: 'simple' | 'medium' | 'complex';
  hasNumber: boolean;
  hasExample: boolean;
  isDefinition: boolean;
  isProcess: boolean;
  isApplication: boolean;
}

export interface ProcessedContent {
  topic: string;
  sentences: ProcessedSentence[];
  index: Record<string, number[]>;
  definitions: ProcessedSentence[];
  processes: ProcessedSentence[];
  examples: ProcessedSentence[];
  applications: ProcessedSentence[];
  facts: ProcessedSentence[];
  processedAt: string;
}

export function preprocessContent(rawContent: string, topic: string): ProcessedContent {
  let text = String(rawContent || '');
  text = text.replace(/\[\d+\]/g, '');
  text = text.replace(/==+\s*(.*?)\s*==+/g, '$1:');
  text = text.replace(/\{\{.*?\}\}/g, '');
  text = text.replace(/https?:\/\/\S+/g, '');
  text = text.replace(/\(.*?\)/g, '');
  text = text.replace(/See also:.*/gi, '');
  text = text.replace(/References:.*/gi, '');
  text = text.replace(/External links:.*/gi, '');
  text = text.replace(/Further reading:.*/gi, '');
  text = text.replace(/\n{3,}/g, '\n\n');
  text = text.replace(/[ \t]+/g, ' ');

  const rawSentences = text.match(/[^.!?]+[.!?]+/g) || [];
  const qualitySentences = rawSentences
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 40 && sentence.length < 350)
    .filter((sentence) => !sentence.match(/^\d+$/))
    .filter((sentence) => sentence.split(' ').length > 6)
    .filter((sentence) => !sentence.toLowerCase().startsWith('see also'))
    .filter((sentence) => !sentence.toLowerCase().startsWith('this article'))
    .filter((sentence) => !sentence.toLowerCase().startsWith('in this'));

  const activeVoice = qualitySentences.map(convertToActiveVoice);
  const brokenSentences = activeVoice.flatMap(breakLongSentence);
  const standardized = brokenSentences.map((sentence) => standardizeTerminology(sentence, topic));
  const categorized = standardized.map((sentence) => ({
    sentence,
    category: categorizeSentence(sentence),
    keywords: extractKeywords(sentence),
    complexity: measureComplexity(sentence),
    hasNumber: /\d+/.test(sentence),
    hasExample: /for example|such as|for instance/i.test(sentence),
    isDefinition: /is defined|refers to|is a type|is the process|is a|are a/i.test(sentence),
    isProcess: /when|causes|results in|leads to|produces|converts/i.test(sentence),
    isApplication: /used in|application|important|essential|plays a role/i.test(sentence),
  }));

  const unique = removeDuplicateSentences(categorized);
  const index = buildSearchIndex(unique);

  return {
    topic,
    sentences: unique,
    index,
    definitions: unique.filter((sentence) => sentence.isDefinition),
    processes: unique.filter((sentence) => sentence.isProcess),
    examples: unique.filter((sentence) => sentence.hasExample),
    applications: unique.filter((sentence) => sentence.isApplication),
    facts: unique.filter((sentence) => sentence.hasNumber),
    processedAt: new Date().toISOString(),
  };
}

function convertToActiveVoice(sentence: string): string {
  return sentence
    .replace(/is being (.+?) by/g, '$1s')
    .replace(/was (.+?) by (.*)/g, '$2 $1')
    .replace(/were (.+?) by (.*)/g, '$2 $1')
    .replace(/has been (.+?) by (.*)/g, '$2 has $1')
    .replace(/can be (.+?) by (.*)/g, '$2 can $1');
}

function breakLongSentence(sentence: string): string[] {
  const words = sentence.split(' ');
  if (words.length <= 25) return [sentence];

  const breakPoints = [
    sentence.indexOf(', which '),
    sentence.indexOf(', where '),
    sentence.indexOf(', and '),
    sentence.indexOf('; '),
    sentence.indexOf(', but '),
    sentence.indexOf(', however '),
  ].filter((index) => index > 20 && index < sentence.length - 20);

  if (breakPoints.length === 0) return [sentence];

  const breakAt = Math.min(...breakPoints);
  const first = `${sentence.slice(0, breakAt)}.`;
  const second = sentence.slice(breakAt + 2).trim();
  const secondCapitalized = second ? second.charAt(0).toUpperCase() + second.slice(1) : '';
  return [first, secondCapitalized].filter((part) => part.length > 20);
}

function standardizeTerminology(sentence: string, _topic: string): string {
  const terminologyMap: Record<string, string[]> = {
    photosynthesis: ['photosynthetic process', 'light dependent reaction'],
    'deoxyribonucleic acid': ['dna'],
    'ribonucleic acid': ['rna'],
    'adenosine triphosphate': ['atp'],
    deoxyribonucleic: ['dna'],
  };

  let standardized = sentence;
  for (const [standard, variants] of Object.entries(terminologyMap)) {
    for (const variant of variants) {
      const regex = new RegExp(`\\b${variant}\\b`, 'gi');
      standardized = standardized.replace(regex, standard);
    }
  }
  return standardized;
}

function removeDuplicateSentences(sentences: ProcessedSentence[]): ProcessedSentence[] {
  const seen = new Set<string>();
  return sentences.filter((item) => {
    const key = item.sentence.toLowerCase().replace(/\s+/g, ' ').slice(0, 50);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function extractKeywords(sentence: string): string[] {
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
    'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'shall', 'can',
    'need', 'dare', 'ought', 'used', 'and', 'but', 'or', 'nor', 'for', 'yet', 'so', 'as', 'at',
    'by', 'in', 'of', 'on', 'to', 'up', 'with', 'it', 'its', 'this', 'that', 'these', 'those',
    'they', 'them', 'their', 'which', 'who', 'whom', 'what', 'when', 'where', 'why', 'how',
  ]);

  return sentence
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^a-z]/g, ''))
    .filter((word) => word.length > 3 && !stopWords.has(word));
}

function measureComplexity(sentence: string): 'simple' | 'medium' | 'complex' {
  const wordCount = sentence.split(' ').length;
  const avgWordLength = sentence.replace(/\s+/g, '').length / Math.max(wordCount, 1);
  if (wordCount < 12 && avgWordLength < 6) return 'simple';
  if (wordCount < 20 && avgWordLength < 8) return 'medium';
  return 'complex';
}

function buildSearchIndex(sentences: ProcessedSentence[]): Record<string, number[]> {
  const index: Record<string, number[]> = {};
  sentences.forEach((item, itemIndex) => {
    for (const keyword of item.keywords) {
      if (!index[keyword]) index[keyword] = [];
      index[keyword].push(itemIndex);
    }
  });
  return index;
}

function categorizeSentence(sentence: string): string {
  const lower = sentence.toLowerCase();
  if (/is defined|refers to|is a type|is the process|is a |are a/.test(lower)) return 'definition';
  if (/when|causes|results in|leads to|produces|converts|transforms/.test(lower)) return 'process';
  if (/for example|such as|for instance|including|like/.test(lower)) return 'example';
  if (/\d{4}|discovered|invented|first|named after|developed by/.test(lower)) return 'fact';
  if (/used in|application|important|essential|plays a role|enables/.test(lower)) return 'application';
  return 'description';
}
