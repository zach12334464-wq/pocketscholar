export interface ExplanationTemplate {
  type: string;
  template: (topic: string, facts: string[]) => string;
}

const EXPLANATION_TEMPLATES: ExplanationTemplate[] = [
  {
    type: 'definition_with_context',
    template: (_topic, facts) => {
      const definition = facts.find((fact) => /\b(is|refers)\b/i.test(fact)) || facts[0];
      const context = facts.find((fact) => fact !== definition) || '';
      return `${definition}${context ? ` To understand this better: ${lowercaseStart(context)}` : ''}`;
    },
  },
  {
    type: 'process_explanation',
    template: (topic, facts) => {
      const steps = facts.slice(0, 3);
      if (steps.length < 2) return steps[0] || '';
      return `The process of ${topic} works as follows: First, ${lowercaseStart(steps[0])} Then, ${lowercaseStart(steps[1])}${steps[2] ? ` Finally, ${lowercaseStart(steps[2])}` : ''}`;
    },
  },
  {
    type: 'comparison_explanation',
    template: (topic, facts) => {
      if (facts.length < 2) return facts[0] || '';
      return `When examining ${topic}, it is important to understand two key aspects: ${facts[0]} On the other hand, ${lowercaseStart(facts[1])}`;
    },
  },
  {
    type: 'importance_explanation',
    template: (topic, facts) => {
      const importanceFact =
        facts.find((fact) => /\bimportant|essential|critical|used\b/i.test(fact)) || facts[0];
      return `Understanding ${topic} is valuable because ${lowercaseStart(importanceFact)} This knowledge is applicable in many real world situations.`;
    },
  },
  {
    type: 'simplified_explanation',
    template: (_topic, facts) => {
      const shortFacts = facts.filter((fact) => fact.length < 100).slice(0, 2);
      if (shortFacts.length === 0) return facts[0] ? `${facts[0].split('.')[0]}.` : '';
      return `In simple terms, ${lowercaseStart(shortFacts[0])} Put another way: ${shortFacts[1] ? lowercaseStart(shortFacts[1]) : 'this is the core concept you need to understand.'}`;
    },
  },
  {
    type: 'historical_explanation',
    template: (topic, facts) => {
      const historicalFacts = facts.filter((fact) => /\d{4}/.test(fact) || /\bcentury|was discovered\b/i.test(fact));
      if (historicalFacts.length === 0) return facts[0] || '';
      return `The history of ${topic} is fascinating: ${historicalFacts.slice(0, 2).join(' Furthermore, ')}`;
    },
  },
  {
    type: 'example_based_explanation',
    template: (_topic, facts) => {
      const exampleFact = facts.find((fact) => /\bfor example|such as\b/i.test(fact)) || facts[0];
      const mainFact = facts.find((fact) => fact !== exampleFact) || '';
      return `${mainFact ? `${mainFact} ` : ''}To make this concrete: ${lowercaseStart(exampleFact)}`;
    },
  },
];

export function generateExplanation(
  topic: string,
  facts: string[],
  questionType: string,
  depthLevel: number
): string {
  if (facts.length === 0) return '';

  let templateType = 'definition_with_context';
  if (questionType === 'explanation' || questionType === 'howTo') templateType = 'process_explanation';
  if (questionType === 'comparison') templateType = 'comparison_explanation';
  if (questionType === 'importance' || questionType === 'why') templateType = 'importance_explanation';
  if (questionType === 'simplify') templateType = 'simplified_explanation';
  if (questionType === 'history') templateType = 'historical_explanation';
  if (questionType === 'example') templateType = 'example_based_explanation';

  const template = EXPLANATION_TEMPLATES.find((entry) => entry.type === templateType) || EXPLANATION_TEMPLATES[0];
  const primaryExplanation = template.template(topic, facts);

  let additionalContent = '';
  if (depthLevel >= 2 && facts.length > 2) {
    const remainingFacts = facts.slice(2, 4);
    if (remainingFacts.length > 0) {
      additionalContent = `\n\nGoing deeper: ${remainingFacts.join(' Additionally, ')}`;
    }
  }

  if (depthLevel >= 3 && facts.length > 4) {
    const advancedFacts = facts.slice(4, 6);
    if (advancedFacts.length > 0) {
      additionalContent += `\n\nFor a more advanced understanding: ${advancedFacts.join(' ')}`;
    }
  }

  return `${primaryExplanation}${additionalContent}`.trim();
}

export function generateComparison(
  topicA: string,
  topicB: string,
  factsA: string[],
  factsB: string[]
): string {
  const propertiesA = factsA.slice(0, 3);
  const propertiesB = factsB.slice(0, 3);
  if (propertiesA.length === 0 && propertiesB.length === 0) {
    return '';
  }

  let comparison = `Here is how ${topicA} and ${topicB} compare:\n\n`;
  comparison += `${topicA}:\n${(propertiesA.length > 0 ? propertiesA : [`I found limited direct facts about ${topicA} in your packs.`]).map((fact) => `- ${fact}`).join('\n')}\n\n`;
  comparison += `${topicB}:\n${(propertiesB.length > 0 ? propertiesB : [`I found limited direct facts about ${topicB} in your packs.`]).map((fact) => `- ${fact}`).join('\n')}\n\n`;

  const similarities = factsA.filter((factA) =>
    factsB.some((factB) => {
      const wordsA = factA.toLowerCase().split(' ');
      const wordsB = factB.toLowerCase().split(' ');
      return wordsA.filter((word) => word.length > 4 && wordsB.includes(word)).length > 2;
    })
  );

  if (similarities.length > 0) {
    comparison += `Key similarity: Both share characteristics related to ${extractCommonTheme(similarities[0])}.`;
  }

  return comparison.trim();
}

function extractCommonTheme(sentence: string): string {
  const words = sentence
    .toLowerCase()
    .split(' ')
    .filter((word) => word.length > 5);
  return words.slice(0, 3).join(' ') || 'similar underlying principles';
}

function lowercaseStart(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}
