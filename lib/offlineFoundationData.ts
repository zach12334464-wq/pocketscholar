import type { ParsedIntent } from './nlu';

export type FoundationKnowledgeEntry = {
  topic: string;
  subject: string;
  aliases: string[];
  keywords: string[];
  summary: string;
  facts: string[];
  relatedTopics?: string[];
};

export type FoundationKnowledgeMatch = {
  entry: FoundationKnowledgeEntry;
  score: number;
  matchedTerms: string[];
};

export type FoundationContext = {
  primary: FoundationKnowledgeEntry | null;
  related: FoundationKnowledgeEntry[];
  facts: string[];
  relatedTopics: string[];
};

const FOUNDATION_KNOWLEDGE: FoundationKnowledgeEntry[] = [
  {
    topic: 'fraction',
    subject: 'Mathematics',
    aliases: ['fractions', 'numerator', 'denominator'],
    keywords: ['part', 'whole', 'ratio', 'divide'],
    summary: 'A fraction shows part of a whole by comparing selected parts to the total equal parts.',
    facts: [
      'The numerator shows how many parts are selected.',
      'The denominator shows how many equal parts make the whole.',
      'Fractions can be written as decimals and percentages.',
    ],
    relatedTopics: ['percentage', 'equation'],
  },
  {
    topic: 'percentage',
    subject: 'Mathematics',
    aliases: ['percent', 'percentages'],
    keywords: ['out of 100', 'fraction', 'decimal'],
    summary: 'A percentage is a way of expressing a quantity as parts out of one hundred.',
    facts: [
      '25% means 25 out of 100.',
      'Percentages can be converted into fractions and decimals.',
      'Percentages are useful for comparison and change.',
    ],
    relatedTopics: ['fraction'],
  },
  {
    topic: 'equation',
    subject: 'Mathematics',
    aliases: ['equations', 'algebra equation'],
    keywords: ['algebra', 'variable', 'solve'],
    summary: 'An equation shows that two expressions are equal.',
    facts: [
      'Solving an equation means finding the value of the variable that makes both sides equal.',
      'You keep an equation balanced by doing the same thing to both sides.',
      'Equations are used to model unknown quantities.',
    ],
    relatedTopics: ['variable', 'fraction'],
  },
  {
    topic: 'variable',
    subject: 'Mathematics',
    aliases: ['variables'],
    keywords: ['symbol', 'unknown', 'algebra'],
    summary: 'A variable is a symbol that stands for an unknown or changeable value.',
    facts: [
      'Variables are often shown with letters such as x or y.',
      'They are used in expressions and equations.',
      'A variable may represent a number that has not been found yet.',
    ],
    relatedTopics: ['equation', 'algorithm'],
  },
  {
    topic: 'cell',
    subject: 'Biology',
    aliases: ['cells', 'animal cell', 'plant cell'],
    keywords: ['organism', 'nucleus', 'membrane'],
    summary: 'A cell is the basic structural and functional unit of living things.',
    facts: [
      'Cells carry out the processes needed for life.',
      'Plant cells have structures such as a cell wall and chloroplasts.',
      'Animal and plant cells both contain a nucleus, membrane, and cytoplasm.',
    ],
    relatedTopics: ['mitosis', 'dna', 'osmosis', 'diffusion'],
  },
  {
    topic: 'photosynthesis',
    subject: 'Biology',
    aliases: ['plant food', 'chlorophyll'],
    keywords: ['sunlight', 'glucose', 'oxygen', 'carbon dioxide'],
    summary: 'Photosynthesis is the process by which green plants make glucose using sunlight, carbon dioxide, and water.',
    facts: [
      'Chlorophyll helps trap light energy.',
      'Photosynthesis produces oxygen as a by-product.',
      'The glucose produced can be used for energy and growth.',
    ],
    relatedTopics: ['respiration', 'cell'],
  },
  {
    topic: 'respiration',
    subject: 'Biology',
    aliases: ['cellular respiration'],
    keywords: ['energy', 'glucose', 'oxygen', 'atp'],
    summary: 'Respiration is the process that releases energy from food.',
    facts: [
      'Aerobic respiration uses oxygen.',
      'Respiration allows cells to release usable energy.',
      'Respiration is different from breathing, though breathing supports it.',
    ],
    relatedTopics: ['photosynthesis', 'cell'],
  },
  {
    topic: 'osmosis',
    subject: 'Biology',
    aliases: ['water movement'],
    keywords: ['water', 'membrane', 'concentration'],
    summary: 'Osmosis is the movement of water through a partially permeable membrane from a region of higher water concentration to lower water concentration.',
    facts: [
      'Osmosis only refers to the movement of water molecules.',
      'It depends on concentration differences across the membrane.',
      'Osmosis is important in plant and animal cells.',
    ],
    relatedTopics: ['diffusion', 'cell'],
  },
  {
    topic: 'diffusion',
    subject: 'Biology',
    aliases: ['particle movement'],
    keywords: ['particles', 'concentration', 'spread'],
    summary: 'Diffusion is the net movement of particles from a region of higher concentration to lower concentration.',
    facts: [
      'Diffusion happens because particles move randomly.',
      'It continues until particles are more evenly spread.',
      'Diffusion helps substances move in and out of cells.',
    ],
    relatedTopics: ['osmosis', 'cell'],
  },
  {
    topic: 'mitosis',
    subject: 'Biology',
    aliases: ['cell division'],
    keywords: ['chromosomes', 'nucleus', 'growth'],
    summary: 'Mitosis is the process by which one cell divides to form two genetically identical cells.',
    facts: [
      'Mitosis supports growth, repair, and replacement of cells.',
      'The chromosomes are copied before the cell divides.',
      'The daughter cells have the same genetic information as the original cell.',
    ],
    relatedTopics: ['cell', 'dna'],
  },
  {
    topic: 'dna',
    subject: 'Biology',
    aliases: ['deoxyribonucleic acid', 'genes'],
    keywords: ['genetic', 'chromosome', 'inheritance'],
    summary: 'DNA carries the genetic instructions used in living things.',
    facts: [
      'DNA helps determine inherited characteristics.',
      'Genes are sections of DNA.',
      'DNA is found mainly in the nucleus of cells.',
    ],
    relatedTopics: ['cell', 'mitosis'],
  },
  {
    topic: 'atom',
    subject: 'Chemistry',
    aliases: ['atoms', 'atomic structure'],
    keywords: ['proton', 'neutron', 'electron', 'nucleus'],
    summary: 'An atom is the basic unit of an element.',
    facts: [
      'Protons and neutrons are found in the nucleus.',
      'Electrons move around the nucleus in energy levels.',
      'The number of protons identifies the element.',
    ],
    relatedTopics: ['chemical bond', 'acid and base'],
  },
  {
    topic: 'chemical bond',
    subject: 'Chemistry',
    aliases: ['chemical bonds', 'ionic bond', 'covalent bond'],
    keywords: ['atoms', 'join', 'electrons', 'compound'],
    summary: 'A chemical bond is the force that holds atoms together in a substance.',
    facts: [
      'Ionic bonds involve transfer of electrons.',
      'Covalent bonds involve sharing of electrons.',
      'Bonding helps atoms reach more stable arrangements.',
    ],
    relatedTopics: ['atom', 'acid and base'],
  },
  {
    topic: 'acid and base',
    subject: 'Chemistry',
    aliases: ['acids', 'bases', 'acid base'],
    keywords: ['ph', 'neutral', 'reaction'],
    summary: 'Acids and bases are substances with different chemical properties, often described using the pH scale.',
    facts: [
      'Acids usually have a pH below 7, while bases usually have a pH above 7.',
      'A neutral substance has a pH of 7.',
      'Indicators can help show whether a substance is acidic or basic.',
    ],
    relatedTopics: ['atom', 'chemical bond'],
  },
  {
    topic: 'force',
    subject: 'Physics',
    aliases: ['forces'],
    keywords: ['push', 'pull', 'motion'],
    summary: 'A force is a push or pull that can change the motion of an object.',
    facts: [
      'Forces can start, stop, speed up, slow down, or change direction.',
      'Forces are measured in newtons.',
      'Balanced forces do not change motion, but unbalanced forces do.',
    ],
    relatedTopics: ['gravity', 'energy', 'electricity'],
  },
  {
    topic: 'energy',
    subject: 'Physics',
    aliases: ['forms of energy'],
    keywords: ['work', 'kinetic', 'potential', 'transfer'],
    summary: 'Energy is the ability to do work or cause change.',
    facts: [
      'Energy exists in forms such as kinetic, potential, thermal, and electrical energy.',
      'Energy can be transferred and transformed.',
      'Energy is conserved, which means it is not destroyed but changes form.',
    ],
    relatedTopics: ['force', 'electricity'],
  },
  {
    topic: 'gravity',
    subject: 'Physics',
    aliases: ['gravitational force'],
    keywords: ['mass', 'pull', 'attraction'],
    summary: 'Gravity is the force of attraction between masses.',
    facts: [
      'Gravity pulls objects toward the Earth.',
      'The more mass an object has, the stronger its gravitational pull.',
      'Gravity affects motion, weight, and the movement of planets.',
    ],
    relatedTopics: ['force', 'energy'],
  },
  {
    topic: 'electricity',
    subject: 'Physics',
    aliases: ['electric current'],
    keywords: ['charge', 'circuit', 'current', 'voltage'],
    summary: 'Electricity involves the movement or presence of electric charge.',
    facts: [
      'Current is the flow of electric charge.',
      'Electric circuits provide a path for current to move.',
      'Voltage pushes charge through a circuit.',
    ],
    relatedTopics: ['energy', 'force'],
  },
  {
    topic: 'democracy',
    subject: 'Social Studies',
    aliases: ['democratic government'],
    keywords: ['vote', 'citizens', 'government', 'rights'],
    summary: 'Democracy is a system of government in which people take part in choosing leaders and shaping decisions.',
    facts: [
      'Voting is a common democratic process.',
      'Democracy is linked to rights, representation, and accountability.',
      'Different democracies may use different structures and institutions.',
    ],
    relatedTopics: ['human rights', 'globalization'],
  },
  {
    topic: 'human rights',
    subject: 'Social Studies',
    aliases: ['rights'],
    keywords: ['freedom', 'justice', 'equality'],
    summary: 'Human rights are basic freedoms and protections that belong to all people.',
    facts: [
      'Human rights include ideas such as freedom, equality, and dignity.',
      'They are often protected through laws and international agreements.',
      'Human rights matter because they help protect people from unfair treatment.',
    ],
    relatedTopics: ['democracy'],
  },
  {
    topic: 'globalization',
    subject: 'Social Studies',
    aliases: ['globalisation'],
    keywords: ['world', 'trade', 'connection', 'countries'],
    summary: 'Globalization is the growing connection and interaction between countries, economies, and cultures.',
    facts: [
      'Globalization can increase trade and communication across countries.',
      'It can spread ideas, products, and cultural influences quickly.',
      'Globalization can create both opportunities and challenges for societies.',
    ],
    relatedTopics: ['democracy', 'inflation'],
  },
  {
    topic: 'industrial revolution',
    subject: 'History',
    aliases: ['industrialization'],
    keywords: ['machines', 'factories', 'urbanization'],
    summary: 'The Industrial Revolution was a period of major change when machine production transformed work, transport, and society.',
    facts: [
      'Factories increased large-scale production.',
      'Urbanization grew as more people moved to towns and cities.',
      'The period changed economies, labor, and daily life.',
    ],
    relatedTopics: ['colonialism', 'world war one'],
  },
  {
    topic: 'colonialism',
    subject: 'History',
    aliases: ['empire', 'colonization'],
    keywords: ['control', 'territory', 'power'],
    summary: 'Colonialism is the control of one territory or people by another power.',
    facts: [
      'Colonial powers often controlled land, labor, and resources.',
      'Colonialism shaped politics, economies, and cultures.',
      'Resistance and independence movements developed in response.',
    ],
    relatedTopics: ['industrial revolution', 'world war two'],
  },
  {
    topic: 'world war one',
    subject: 'History',
    aliases: ['ww1', 'first world war'],
    keywords: ['alliance', 'conflict', 'europe', 'trench'],
    summary: 'World War One was a major international conflict fought mainly in Europe from 1914 to 1918.',
    facts: [
      'The war involved alliances between major powers.',
      'Trench warfare became a major feature of the conflict.',
      'The war caused massive loss of life and political change.',
    ],
    relatedTopics: ['world war two', 'industrial revolution'],
  },
  {
    topic: 'world war two',
    subject: 'History',
    aliases: ['ww2', 'second world war'],
    keywords: ['axis', 'allies', 'global conflict'],
    summary: 'World War Two was a global conflict fought from 1939 to 1945.',
    facts: [
      'The war involved the Axis and Allied powers.',
      'It affected Europe, Asia, Africa, and the Pacific.',
      'The war reshaped global politics and international relations.',
    ],
    relatedTopics: ['world war one', 'colonialism'],
  },
  {
    topic: 'theme',
    subject: 'English Literature',
    aliases: ['themes'],
    keywords: ['message', 'idea', 'literature'],
    summary: 'A theme is the central idea or message explored in a text.',
    facts: [
      'Themes often connect to human experiences and values.',
      'A text can contain more than one theme.',
      'Themes are supported by plot, setting, characters, and language.',
    ],
    relatedTopics: ['metaphor', 'character analysis'],
  },
  {
    topic: 'metaphor',
    subject: 'English Literature',
    aliases: ['metaphors'],
    keywords: ['figurative language', 'comparison'],
    summary: 'A metaphor compares one thing to another by saying one thing is another.',
    facts: [
      'Metaphors create vivid meaning without using "like" or "as."',
      'They help readers picture ideas in a stronger way.',
      'Metaphors are common in poetry and descriptive writing.',
    ],
    relatedTopics: ['simile', 'theme'],
  },
  {
    topic: 'simile',
    subject: 'English Literature',
    aliases: ['similes'],
    keywords: ['like', 'as', 'comparison'],
    summary: 'A simile compares two different things by using "like" or "as."',
    facts: [
      'Similes help make descriptions more vivid.',
      'They are a common form of figurative language.',
      'Unlike metaphors, similes use direct comparison words.',
    ],
    relatedTopics: ['metaphor', 'theme'],
  },
  {
    topic: 'character analysis',
    subject: 'English Literature',
    aliases: ['character', 'characters'],
    keywords: ['traits', 'motivation', 'text evidence'],
    summary: 'Character analysis explains a character’s traits, actions, motives, and development in a text.',
    facts: [
      'Strong character analysis uses evidence from the text.',
      'A character can change over the course of a story.',
      'Writers reveal character through actions, speech, thoughts, and relationships.',
    ],
    relatedTopics: ['theme', 'paragraph'],
  },
  {
    topic: 'paragraph',
    subject: 'English Language',
    aliases: ['paragraphs'],
    keywords: ['topic sentence', 'supporting details', 'writing'],
    summary: 'A paragraph is a group of related sentences built around one main idea.',
    facts: [
      'A strong paragraph usually begins with a clear topic sentence.',
      'Supporting details explain, prove, or develop the idea.',
      'A closing sentence can help the paragraph feel complete.',
    ],
    relatedTopics: ['essay structure'],
  },
  {
    topic: 'essay structure',
    subject: 'English Language',
    aliases: ['essay', 'essay writing'],
    keywords: ['introduction', 'body', 'conclusion'],
    summary: 'Essay structure is the organized layout of an essay, usually including an introduction, body paragraphs, and a conclusion.',
    facts: [
      'The introduction presents the topic and main argument.',
      'Body paragraphs develop the main points with evidence and explanation.',
      'The conclusion brings the ideas together clearly.',
    ],
    relatedTopics: ['paragraph'],
  },
  {
    topic: 'algorithm',
    subject: 'Computer Science',
    aliases: ['algorithms'],
    keywords: ['steps', 'procedure', 'solve'],
    summary: 'An algorithm is a clear step-by-step method for solving a problem or completing a task.',
    facts: [
      'Algorithms should be logical and ordered.',
      'A good algorithm can be tested and improved.',
      'Programming often turns algorithms into code.',
    ],
    relatedTopics: ['loop', 'database', 'variable'],
  },
  {
    topic: 'database',
    subject: 'Computer Science',
    aliases: ['databases'],
    keywords: ['data', 'table', 'storage'],
    summary: 'A database is an organized system for storing and managing information.',
    facts: [
      'Databases often store data in tables with rows and columns.',
      'They make it easier to search, update, and analyze information.',
      'SQL is commonly used to work with relational databases.',
    ],
    relatedTopics: ['algorithm'],
  },
  {
    topic: 'loop',
    subject: 'Computer Science',
    aliases: ['loops', 'iteration'],
    keywords: ['repeat', 'program', 'condition'],
    summary: 'A loop is a programming structure that repeats instructions.',
    facts: [
      'Loops help avoid repeating the same code many times.',
      'A loop usually continues while a condition is true.',
      'Common loop ideas include counting, checking conditions, and iteration.',
    ],
    relatedTopics: ['algorithm', 'variable'],
  },
  {
    topic: 'ecosystem',
    subject: 'General Science',
    aliases: ['ecosystems'],
    keywords: ['organisms', 'environment', 'interact'],
    summary: 'An ecosystem is a community of living things interacting with each other and their environment.',
    facts: [
      'Ecosystems include both biotic and abiotic factors.',
      'Energy flows through food chains and food webs.',
      'Changes in one part of an ecosystem can affect the whole system.',
    ],
    relatedTopics: ['biodiversity', 'climate change'],
  },
  {
    topic: 'scientific method',
    subject: 'General Science',
    aliases: ['science process'],
    keywords: ['hypothesis', 'experiment', 'observe'],
    summary: 'The scientific method is a process used to investigate questions and test ideas.',
    facts: [
      'It often includes observation, hypothesis, experiment, analysis, and conclusion.',
      'Evidence is used to support or challenge ideas.',
      'Good investigations are fair, careful, and repeatable.',
    ],
    relatedTopics: ['study skills'],
  },
  {
    topic: 'biodiversity',
    subject: 'General Science',
    aliases: ['biological diversity'],
    keywords: ['species', 'variety', 'ecosystem'],
    summary: 'Biodiversity is the variety of living things in an area or on Earth as a whole.',
    facts: [
      'Biodiversity includes variation in species, genes, and ecosystems.',
      'High biodiversity can make ecosystems more stable.',
      'Human activity can reduce biodiversity through habitat loss and pollution.',
    ],
    relatedTopics: ['ecosystem', 'climate change'],
  },
  {
    topic: 'climate change',
    subject: 'General Science',
    aliases: ['global warming'],
    keywords: ['temperature', 'greenhouse', 'emissions'],
    summary: 'Climate change refers to long-term changes in global or regional climate patterns.',
    facts: [
      'Greenhouse gases can trap heat in the atmosphere.',
      'Climate change can affect weather patterns, sea levels, and ecosystems.',
      'Reducing emissions is one way societies respond to climate change.',
    ],
    relatedTopics: ['ecosystem', 'biodiversity'],
  },
  {
    topic: 'supply and demand',
    subject: 'Economics',
    aliases: ['demand and supply'],
    keywords: ['price', 'market', 'quantity'],
    summary: 'Supply and demand explain how prices and quantities are influenced in a market.',
    facts: [
      'Demand is how much consumers want to buy.',
      'Supply is how much producers are willing to sell.',
      'Prices often move toward a balance between supply and demand.',
    ],
    relatedTopics: ['inflation', 'taxation'],
  },
  {
    topic: 'inflation',
    subject: 'Economics',
    aliases: ['price inflation'],
    keywords: ['prices', 'money', 'purchasing power'],
    summary: 'Inflation is a general rise in prices over time.',
    facts: [
      'When inflation rises, money buys less than before.',
      'Inflation can affect savings, wages, and living costs.',
      'Governments and central banks often monitor inflation closely.',
    ],
    relatedTopics: ['supply and demand', 'taxation'],
  },
  {
    topic: 'taxation',
    subject: 'Economics',
    aliases: ['tax', 'taxes'],
    keywords: ['government', 'revenue', 'income'],
    summary: 'Taxation is the system by which governments collect money from people and businesses.',
    facts: [
      'Taxes help fund public services such as schools, roads, and healthcare.',
      'Different taxes may be charged on income, goods, property, or business activity.',
      'Taxation can influence spending, saving, and government budgets.',
    ],
    relatedTopics: ['inflation', 'supply and demand'],
  },
  {
    topic: 'color theory',
    subject: 'Art and Design',
    aliases: ['colour theory'],
    keywords: ['primary', 'secondary', 'harmony', 'contrast'],
    summary: 'Color theory explains how colors relate, mix, and create visual effects.',
    facts: [
      'Primary colors combine to make secondary colors.',
      'Color choices can create mood, contrast, and emphasis.',
      'Artists use color harmony to create balance in compositions.',
    ],
    relatedTopics: ['portfolio'],
  },
  {
    topic: 'portfolio',
    subject: 'Art and Design',
    aliases: ['art portfolio'],
    keywords: ['showcase', 'work', 'presentation'],
    summary: 'A portfolio is a collection of work used to show skill, growth, and style.',
    facts: [
      'A good portfolio includes strong examples rather than everything.',
      'It should show both skill and creative thinking.',
      'Clear presentation helps viewers understand the work.',
    ],
    relatedTopics: ['color theory'],
  },
  {
    topic: 'ethics',
    subject: 'Religious Studies',
    aliases: ['moral ethics'],
    keywords: ['right', 'wrong', 'moral'],
    summary: 'Ethics is the study of what is right, wrong, and morally responsible.',
    facts: [
      'Ethics asks how people should act.',
      'Different traditions and beliefs may approach ethics differently.',
      'Ethics often connects to fairness, duty, and consequences.',
    ],
    relatedTopics: ['prayer'],
  },
  {
    topic: 'prayer',
    subject: 'Religious Studies',
    aliases: ['worship prayer'],
    keywords: ['faith', 'worship', 'religion'],
    summary: 'Prayer is a practice in which a person communicates with or reflects toward the divine.',
    facts: [
      'Prayer can be private or shared.',
      'It may involve praise, thanks, confession, or requests.',
      'Prayer often plays an important role in religious life and identity.',
    ],
    relatedTopics: ['ethics'],
  },
  {
    topic: 'study skills',
    subject: 'General Science',
    aliases: ['revision skills', 'studying'],
    keywords: ['practice', 'review', 'notes', 'memory'],
    summary: 'Study skills are strategies that help learners understand, remember, and apply information more effectively.',
    facts: [
      'Breaking work into smaller sessions usually helps more than cramming.',
      'Practice questions and recall are stronger than only rereading.',
      'Clear notes and regular review make revision easier.',
    ],
    relatedTopics: ['scientific method'],
  },
];

function normalize(value: string) {
  return value.toLowerCase().trim();
}

function tokenize(value: string) {
  return normalize(value)
    .split(/[^a-z0-9]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 2);
}

function cleanFoundationText(value: string) {
  return value
    .replace(/â€œ|â€|Ã¢â‚¬Å“|Ã¢â‚¬Âœ/g, '"')
    .replace(/â€|Ã¢â‚¬Â|Ã¢â‚¬\x9d/g, '"')
    .replace(/â€˜|Ã¢â‚¬Ëœ|Ã¢â‚¬\x98/g, "'")
    .replace(/â€™|Ã¢â‚¬â„¢|Ã¢â‚¬\x99/g, "'")
    .replace(/â€¢|Ã¢â‚¬Â¢/g, '-')
    .replace(/â€“|â€”|Ã¢â‚¬â€œ|Ã¢â‚¬â€/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function findEntryByTopic(topic: string, subjectHint?: string) {
  const normalizedTopic = normalize(topic);
  return (
    FOUNDATION_KNOWLEDGE.find(
      (entry) =>
        (normalize(entry.topic) === normalizedTopic ||
          entry.aliases.some((alias) => normalize(alias) === normalizedTopic)) &&
        (!subjectHint || normalize(subjectHint) === normalize(entry.subject))
    ) ??
    FOUNDATION_KNOWLEDGE.find(
      (entry) =>
        normalize(entry.topic) === normalizedTopic ||
        entry.aliases.some((alias) => normalize(alias) === normalizedTopic)
    ) ??
    null
  );
}

function scoreEntry(entry: FoundationKnowledgeEntry, query: string, subjectHint?: string) {
  const normalizedQuery = normalize(query);
  const queryTerms = tokenize(query);
  const corpus = [entry.topic, ...entry.aliases, ...entry.keywords, entry.summary, ...entry.facts].join(' ').toLowerCase();
  let score = 0;
  const matchedTerms = new Set<string>();

  if (normalizedQuery === entry.topic.toLowerCase()) score += 14;
  if (entry.aliases.some((alias) => normalize(alias) === normalizedQuery)) score += 12;
  if (subjectHint && normalize(subjectHint) === normalize(entry.subject)) score += 3;

  for (const term of queryTerms) {
    if (normalize(entry.topic).includes(term)) {
      score += 5;
      matchedTerms.add(term);
    } else if (entry.aliases.some((alias) => normalize(alias).includes(term))) {
      score += 4;
      matchedTerms.add(term);
    } else if (entry.keywords.some((keyword) => normalize(keyword).includes(term))) {
      score += 3;
      matchedTerms.add(term);
    } else if (corpus.includes(term)) {
      score += 1;
      matchedTerms.add(term);
    }
  }

  return {
    entry,
    score,
    matchedTerms: Array.from(matchedTerms),
  };
}

export function searchFoundationKnowledge(query: string, subjectHint?: string, intent?: ParsedIntent): FoundationKnowledgeMatch | null {
  const ranked = FOUNDATION_KNOWLEDGE
    .map((entry) => scoreEntry(entry, query, subjectHint))
    .sort((left, right) => right.score - left.score);

  const best = ranked[0];
  if (!best) return null;

  const minimumScore = intent?.intent === 'definition' || intent?.intent === 'helpMe' ? 4 : 5;
  return best.score >= minimumScore ? best : null;
}

export function getFoundationContext(topic: string, subjectHint?: string, limit = 6): FoundationContext {
  const primary = findEntryByTopic(topic, subjectHint) ?? searchFoundationKnowledge(topic, subjectHint)?.entry ?? null;
  if (!primary) {
    return { primary: null, related: [], facts: [], relatedTopics: [] };
  }

  const related = (primary.relatedTopics ?? [])
    .map((relatedTopic) => findEntryByTopic(relatedTopic, primary.subject))
    .filter((entry): entry is FoundationKnowledgeEntry => Boolean(entry))
    .slice(0, 3);

  const facts = [primary.summary, ...primary.facts, ...related.map((entry) => entry.summary), ...related.flatMap((entry) => entry.facts)]
    .map(cleanFoundationText)
    .filter(Boolean)
    .slice(0, limit);

  return {
    primary,
    related,
    facts,
    relatedTopics: related.map((entry) => entry.topic),
  };
}

export function buildFoundationAnswer(match: FoundationKnowledgeMatch, intent?: ParsedIntent) {
  const { entry } = match;
  const intro =
    intent?.intent === 'definition'
      ? `${entry.topic.charAt(0).toUpperCase() + entry.topic.slice(1)}: ${cleanFoundationText(entry.summary)}`
      : cleanFoundationText(entry.summary);

  const support =
    intent?.intent === 'howTo' || intent?.intent === 'helpMe'
      ? entry.facts.map((fact, index) => `${index + 1}. ${cleanFoundationText(fact)}`).join('\n')
      : entry.facts.map((fact) => `- ${cleanFoundationText(fact)}`).join('\n');

  const relatedLine =
    entry.relatedTopics && entry.relatedTopics.length > 0
      ? `This also connects to ${entry.relatedTopics.slice(0, 2).join(' and ')}.`
      : '';

  return [
    intro,
    support,
    relatedLine,
    `This answer comes from PocketScholar's built-in offline foundation knowledge for ${entry.subject}.`,
  ]
    .filter(Boolean)
    .join('\n\n')
    .trim();
}
