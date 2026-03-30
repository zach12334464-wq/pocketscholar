import type { ParsedIntent } from './nlu';

export interface ThreadState {
  currentGoal: string;
  currentMood: 'neutral' | 'positive' | 'negative' | 'confused' | 'frustrated';
  preferredStyle: 'simple' | 'direct' | 'detailed' | 'mini_lite';
  unresolvedQuestions: string[];
  activeMode: 'conversation' | 'study' | 'generation' | 'quiz';
}

type BuildThreadStateInput = {
  question: string;
  intent: ParsedIntent;
  previousSummary?: string;
  previousState?: ThreadState | null;
  responseText?: string;
  route: ThreadState['activeMode'];
};

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function detectGoal(question: string, intent: ParsedIntent) {
  if (intent.intent === 'generation') return 'create writing';
  if (intent.intent === 'quiz') return 'practice recall';
  if (intent.intent === 'comparison') return 'compare topics';
  if (intent.intent === 'formula') return 'solve or calculate';
  if (intent.intent === 'helpMe' || intent.intent === 'howTo') return 'learn step by step';
  if (intent.intent === 'conversation') return 'casual chat';
  if (/\bwhy\b/i.test(question)) return 'understand reasoning';
  if (/\bhow\b/i.test(question)) return 'understand process';
  return 'understand topic';
}

function detectPreferredStyle(question: string, intent: ParsedIntent): ThreadState['preferredStyle'] {
  if (intent.sentiment === 'confused') return 'simple';
  if (intent.intent === 'conversation' && question.trim().split(/\s+/).filter(Boolean).length <= 6) return 'mini_lite';
  if (intent.complexity === 'complex' || /\b(detail|deep|advanced|analyze|evaluate)\b/i.test(question)) return 'detailed';
  return 'direct';
}

function buildUnresolvedQuestions(question: string, previousState?: ThreadState | null, responseText?: string) {
  const carry = previousState?.unresolvedQuestions ?? [];
  const unresolved = [...carry];
  if (/\?$/.test(question.trim()) || /\b(why|how|what|explain|compare|help)\b/i.test(question)) {
    unresolved.unshift(question.trim());
  }

  if (responseText && /\b(want me to|should i|if you want)\b/i.test(responseText)) {
    unresolved.unshift('follow up available');
  }

  return uniqueStrings(unresolved).slice(0, 6);
}

export function buildThreadState(input: BuildThreadStateInput): ThreadState {
  return {
    currentGoal: detectGoal(input.question, input.intent),
    currentMood: input.intent.sentiment,
    preferredStyle: detectPreferredStyle(input.question, input.intent),
    unresolvedQuestions: buildUnresolvedQuestions(input.question, input.previousState, input.responseText),
    activeMode: input.route,
  };
}

export function summarizeThreadState(state?: ThreadState | null) {
  if (!state) return '';
  const pieces = [
    `Goal: ${state.currentGoal}`,
    `Mood: ${state.currentMood}`,
    `Style: ${state.preferredStyle}`,
    state.unresolvedQuestions.length > 0 ? `Open loops: ${state.unresolvedQuestions.slice(0, 2).join(' | ')}` : '',
  ].filter(Boolean);
  return pieces.join('. ');
}
