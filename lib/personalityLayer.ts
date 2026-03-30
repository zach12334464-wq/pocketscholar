const OPENING_PHRASES: Record<string, string[]> = {
  definition: [
    'Here is the core idea:',
    'In simple terms:',
    'The short answer is:',
    'At the center of it:',
  ],
  explanation: [
    'Here is the clearest way to think about it:',
    'This works in a pretty direct way:',
    'Let us unpack it carefully:',
    'The logic behind it is:',
    'Here is the main idea:',
  ],
  example: [
    'Here are a couple of solid examples:',
    'A simple example helps here:',
    'This becomes clearer with an example:',
  ],
  formula: [
    'This is the formula to use:',
    'Here is the equation that matters:',
    'The useful formula here is:',
  ],
  comparison: [
    'Here is the key comparison:',
    'The main difference is this:',
    'Side by side, it looks like this:',
  ],
  why: [
    'The reason is:',
    'What drives this is:',
    'The logic behind it is:',
  ],
  howTo: [
    'Here is a clean way to do it:',
    'Step by step, it goes like this:',
    'You can work through it like this:',
  ],
  simplify: [
    'Keeping it simple:',
    'The easy version is:',
    'In the simplest form:',
  ],
  helpMe: [
    'We can make this manageable:',
    'Let us take this one piece at a time:',
    'Here is the cleanest way to approach it:',
  ],
  default: [
    'Here is the clearest version:',
    'This is what stands out most:',
    'Here is the useful part:',
    'This is the main point:',
  ],
};

const CLOSING_PHRASES = [
  'Does that help clarify things?',
  'Want me to go deeper on any part of this?',
  'Let me know if you need more detail on anything.',
  'Feel free to ask if anything is unclear.',
  'Want a quick quiz on this to test your understanding?',
];

const ANALOGIES: Record<string, string> = {
  electricity:
    'Think of it like water flowing through pipes - voltage is the water pressure, current is the flow rate, and resistance is how narrow the pipe is.',
  dna: 'Think of DNA like a recipe book - each gene is a different recipe that tells your body how to build something.',
  photosynthesis:
    'Think of a plant like a solar panel factory - it uses sunlight to manufacture its own food from air and water.',
  gravity:
    'Think of gravity like a heavy ball sitting on a stretched rubber sheet - it pulls everything nearby toward the center.',
  osmosis:
    'Think of osmosis like a crowded room - people naturally move from the packed side to the empty side until it balances out.',
  inflation: 'Think of inflation like shrinking money - the same coin buys less over time as prices rise.',
  atoms: 'Think of an atom like a tiny solar system - the nucleus is the sun and electrons orbit around it like planets.',
  fractions:
    'Think of a fraction like slicing a pizza - the bottom number is how many slices total, the top number is how many you have.',
  momentum:
    'Think of momentum like a bowling ball rolling - the heavier and faster it is the harder it is to stop.',
  democracy: 'Think of democracy like a group project where everyone gets an equal vote on decisions.',
  evolution:
    'Think of evolution like a very slow design process - nature keeps the features that work and discards the ones that do not.',
  circuits: 'Think of a circuit like a road system - electricity travels along paths and needs a complete loop to keep flowing.',
  acids: 'Think of acids like sour foods - lemon juice and vinegar are mild acids you already know from everyday life.',
  cells: 'Think of a cell like a tiny city - it has a control center, power plants, factories and a surrounding wall.',
  algebra: 'Think of algebra like a mystery where x is the unknown clue you are trying to find.',
};

const FOLLOW_UP_QUESTIONS: Record<string, string[]> = {
  photosynthesis: ['Want to know how respiration compares to photosynthesis?', 'Should I explain what chlorophyll actually does?'],
  algebra: ['Want me to walk through solving an example equation?', 'Should I explain what variables represent?'],
  gravity: ['Want to know how gravity affects objects in space?', 'Should I explain how Newton discovered gravity?'],
  electricity: ['Want to understand how circuits work?', 'Should I explain the difference between AC and DC current?'],
  evolution: ['Want to know how natural selection actually works?', 'Should I explain what mutations are?'],
  fractions: ['Want to know how to add fractions together?', 'Should I explain how fractions and decimals connect?'],
  democracy: ['Want to know the different types of democracy?', 'Should I explain how democracy differs from other systems?'],
  cells: ['Want to know the difference between plant and animal cells?', 'Should I explain how cells divide?'],
};

type SentimentTone = 'positive' | 'negative' | 'neutral' | 'confused' | 'frustrated';

type PersonalityOptions = {
  sentiment?: SentimentTone;
  complexity?: 'simple' | 'medium' | 'complex';
};

function hashValue(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function splitSentences(text: string) {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function simplifyForConfused(response: string, topic: string) {
  const sentences = splitSentences(response);
  const shorter = sentences.map((sentence) => {
    if (sentence.length <= 110) {
      return sentence;
    }

    const pieces = sentence.split(/,|;| - /).map((piece) => piece.trim()).filter(Boolean);
    return pieces[0] ? `${pieces[0]}.` : sentence;
  });

  const topicLower = topic.toLowerCase();
  const analogyEntry = Object.entries(ANALOGIES).find(([key]) => topicLower.includes(key));
  const analogy = analogyEntry ? `\n\nExample: ${analogyEntry[1]}` : '';

  return `${shorter.slice(0, 4).join(' ')}${analogy}`.trim();
}

function toNumberedSteps(response: string) {
  const sentences = splitSentences(response);
  if (sentences.length === 0) {
    return response;
  }

  return sentences.map((sentence, index) => `${index + 1}. ${sentence.replace(/^\d+\.\s*/, '')}`).join('\n');
}

export function addPersonality(response: string, questionType: string, topic: string, options: PersonalityOptions = {}): string {
  const openings = OPENING_PHRASES[questionType] || OPENING_PHRASES.default;
  const fallbackOpening = openings[hashValue(`${questionType}:${topic}:${response}`) % openings.length];
  const fallbackClosing = CLOSING_PHRASES[hashValue(`${topic}:${response}:closing` ) % CLOSING_PHRASES.length];
  const sentiment = options.sentiment ?? 'neutral';

  const topicLower = topic.toLowerCase();
  let analogy = '';
  for (const [key, value] of Object.entries(ANALOGIES)) {
    if (topicLower.includes(key)) {
      analogy = `\n\n${value}`;
      break;
    }
  }

  let opening = fallbackOpening;
  let body = response.trim();
  let closing = fallbackClosing;
  const firstSentence = splitSentences(body)[0] || '';
  const alreadyDirect =
    firstSentence.length > 0 &&
    (firstSentence.toLowerCase().includes(topic.toLowerCase()) ||
      /^(about|in simple terms|the short answer|the main difference|step by step)/i.test(firstSentence));

  if (sentiment === 'confused') {
    opening = 'No worries, let me try explaining this differently.';
    body = simplifyForConfused(body, topic);
    closing = 'If you want, I can make it even simpler with one tiny step at a time.';
  } else if (sentiment === 'frustrated') {
    opening = 'I hear you, this can be tricky. Let me make it as clear as possible.';
    body = simplifyForConfused(body, topic);
    closing = 'You are doing well by pushing through the hard parts.';
  } else if (sentiment === 'negative') {
    opening = 'Do not give up on this. Let me break it down into the smallest possible steps.';
    body = toNumberedSteps(body);
    closing = 'Take it one step at a time. You have got this.';
  } else if (sentiment === 'positive') {
    opening = 'Great! Let us keep going.';
    closing = 'Since you are getting this, want to try something harder?';
  }

  const useOpening = !alreadyDirect || sentiment !== 'neutral';
  const useAnalogy = !!analogy && (sentiment === 'confused' || sentiment === 'frustrated' || options.complexity === 'simple');
  const assembled = [
    useOpening ? opening : '',
    body,
    useAnalogy ? analogy.trim() : '',
    closing,
  ]
    .filter(Boolean)
    .join('\n\n')
    .trim();

  return assembled;
}

export function polishResponseText(response: string): string {
  const normalized = response
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const paragraphs = normalized
    .split('\n\n')
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  const cleanedParagraphs = paragraphs.map((paragraph) => {
    const seen = new Set<string>();
    const sentences = splitSentences(paragraph).filter((sentence) => {
      const key = normalizeSimilarityText(sentence);
      if (!key || seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });

    return sentences.length > 0 ? sentences.join(' ') : paragraph;
  });

  return cleanedParagraphs.join('\n\n').trim();
}

export function getFollowUpQuestion(topic: string): string {
  const topicLower = topic.toLowerCase();
  for (const [key, questions] of Object.entries(FOLLOW_UP_QUESTIONS)) {
    if (topicLower.includes(key)) {
      return questions[hashValue(topicLower) % questions.length];
    }
  }
  return '';
}

export function buildQuickQuiz(topic: string, sentences: string[]): string {
  const usable = sentences
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter((sentence) => sentence.length > 25)
    .slice(0, 3);

  if (usable.length === 0) {
    return `1. What is the main idea behind ${topic}?\n2. Why does ${topic} matter?\n3. Can you explain ${topic} in your own words?`;
  }

  return usable
    .map((sentence, index) => `${index + 1}. Based on this idea, what should you remember about ${topic}?\nAnswer check: ${sentence}`)
    .join('\n\n');
}

function normalizeSimilarityText(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isResponseTooSimilar(response: string, previousResponses: Iterable<string>) {
  const current = normalizeSimilarityText(response);
  const currentWords = new Set(current.split(' ').filter((word) => word.length > 3));

  for (const previous of previousResponses) {
    const normalizedPrevious = normalizeSimilarityText(previous);
    if (!normalizedPrevious) {
      continue;
    }

    if (normalizedPrevious === current) {
      return true;
    }

    const previousWords = new Set(normalizedPrevious.split(' ').filter((word) => word.length > 3));
    let overlap = 0;

    for (const word of currentWords) {
      if (previousWords.has(word)) {
        overlap += 1;
      }
    }

    const denominator = Math.max(currentWords.size, previousWords.size, 1);
    if (overlap / denominator >= 0.72) {
      return true;
    }
  }

  return false;
}
