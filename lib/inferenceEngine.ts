export interface InferenceRule {
  condition: (facts: string[], query: string) => boolean;
  conclusion: (facts: string[], query: string, topic: string) => string;
  confidence: number;
}

export interface InferenceResult {
  answer: string;
  inferredFrom: string[];
  confidence: number;
  isInferred: boolean;
}

export function runInferenceEngine(
  query: string,
  topic: string,
  retrievedFacts: string[],
  conversationHistory: { role: string; text: string }[]
): InferenceResult | null {
  const queryLower = query.toLowerCase();
  const conversationFacts = conversationHistory
    .filter((entry) => entry.role === 'user' || entry.role === 'ai')
    .map((entry) => entry.text.trim())
    .filter(Boolean);
  const facts = [...retrievedFacts, ...conversationFacts].filter(Boolean);

  const needsPattern = facts.find((fact) => {
    const lower = fact.toLowerCase();
    return lower.includes('need') || lower.includes('require') || lower.includes('depends on');
  });
  if (needsPattern && (queryLower.includes('without') || queryLower.includes('cannot') || queryLower.includes('cant'))) {
    return {
      answer: `Based on what I know about ${topic}: ${needsPattern} This means that without the required conditions, ${topic} would not function properly.`,
      inferredFrom: [needsPattern],
      confidence: 70,
      isInferred: true,
    };
  }

  const processPattern = facts.find((fact) => {
    const lower = fact.toLowerCase();
    return lower.includes('when') || lower.includes('causes') || lower.includes('results in') || lower.includes('leads to');
  });
  if (processPattern && (queryLower.includes('what happens') || queryLower.includes('what would') || queryLower.includes('if'))) {
    return {
      answer: `Thinking about this logically from what I know about ${topic}: ${processPattern} So in the scenario you are describing, the outcome would follow from this process.`,
      inferredFrom: [processPattern],
      confidence: 65,
      isInferred: true,
    };
  }

  if (queryLower.includes('better') || queryLower.includes('worse') || queryLower.includes('more') || queryLower.includes('less')) {
    const propertyFacts = facts.filter((fact) => /\b(is|has|can)\b/i.test(fact));
    if (propertyFacts.length >= 2) {
      return {
        answer: `Looking at the properties I know about ${topic}:\n\n${propertyFacts.slice(0, 2).join('\n\n')}\n\nBased on this, you can compare them by considering these characteristics.`,
        inferredFrom: propertyFacts.slice(0, 2),
        confidence: 60,
        isInferred: true,
      };
    }
  }

  const definition = facts.find((fact) => {
    const lower = fact.toLowerCase();
    return lower.includes('is a') || lower.includes('is the') || lower.includes('refers to') || lower.includes('defined as');
  });
  if (definition && retrievedFacts.length < 3) {
    return {
      answer: `I do not have specific information about that exact aspect of ${topic}, but from what I know: ${definition} From this we can reason that ${generateExpansion(definition, query)}.`,
      inferredFrom: [definition],
      confidence: 50,
      isInferred: true,
    };
  }

  const historicalFacts = facts.filter((fact) => /\d{4}/.test(fact) || /\bcentury|period\b/i.test(fact));
  if (historicalFacts.length > 0 && (queryLower.includes('when') || queryLower.includes('before') || queryLower.includes('after') || queryLower.includes('during'))) {
    return {
      answer: `Looking at the timeline for ${topic}:\n\n${historicalFacts.slice(0, 3).join('\n\n')}\n\nThis gives us a sense of the historical sequence of events.`,
      inferredFrom: historicalFacts.slice(0, 3),
      confidence: 75,
      isInferred: true,
    };
  }

  return null;
}

function generateExpansion(definition: string, query: string): string {
  const queryWords = query
    .toLowerCase()
    .split(' ')
    .filter((word) => word.length > 3);
  const definitionWords = definition.toLowerCase().split(' ');
  const overlap = queryWords.filter((word) => definitionWords.includes(word));
  if (overlap.length > 0) {
    return `the aspects related to ${overlap.join(' and ')} would follow from these core principles`;
  }
  return 'the specific details would follow from these foundational concepts';
}
