type NaturalRewriteInput = {
  answer: string;
  topic: string;
  style?: 'simple' | 'direct' | 'detailed' | 'mini_lite';
};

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

function removeRigidLeadIns(text: string) {
  return text
    .replace(/\bHere is the clearest version:\s*/gi, '')
    .replace(/\bThis is what stands out most:\s*/gi, '')
    .replace(/\bThis is the main point:\s*/gi, '')
    .replace(/\bIn simple terms:\s*/gi, '')
    .trim();
}

function softenTransitions(text: string) {
  return text
    .replace(/\bStrongest evidence I found:\b/gi, 'The clearest point from the packs is:')
    .replace(/\bStep by step:\b/gi, 'Step by step, it goes like this:')
    .replace(/\bConnections:\b/gi, 'This also connects to:')
    .replace(/\bKey idea to remember:\b/gi, 'The main thing to remember is:')
    .replace(/\bQuick check:\b/gi, 'A quick check is:')
    .trim();
}

function mergeTinySections(answer: string) {
  const sections = splitSections(answer);
  if (sections.length < 2) return answer.trim();

  const merged: string[] = [];
  for (const section of sections) {
    if (merged.length === 0) {
      merged.push(section);
      continue;
    }

    if (section.length < 70 || splitSentences(section).length === 1) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${section}`.trim();
    } else {
      merged.push(section);
    }
  }

  return merged.join('\n\n').trim();
}

function trimOverExplaining(answer: string, style: NaturalRewriteInput['style']) {
  if (style === 'detailed') return answer;
  const sections = splitSections(answer);
  if (sections.length <= 4) return answer;
  return sections.slice(0, style === 'simple' || style === 'mini_lite' ? 3 : 4).join('\n\n').trim();
}

function compactMiniLite(answer: string) {
  const sections = splitSections(answer);
  const limitedSections = sections.slice(0, 3).map((section) => {
    const sentences = splitSentences(section).slice(0, 2);
    return sentences.join(' ');
  });

  return limitedSections.join('\n\n').trim();
}

export function rewriteNaturally(input: NaturalRewriteInput) {
  let answer = input.answer.trim();
  answer = removeRigidLeadIns(answer);
  answer = softenTransitions(answer);
  answer = mergeTinySections(answer);
  if (input.style === 'mini_lite') {
    answer = compactMiniLite(answer);
  }
  answer = trimOverExplaining(answer, input.style);

  if (!new RegExp(`\\b${input.topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(answer.slice(0, 140))) {
    answer = `About ${input.topic}: ${answer}`.trim();
  }

  return answer.replace(/\n{3,}/g, '\n\n').trim();
}
