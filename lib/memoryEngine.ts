import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StoredChatMessage } from './chatHistory';
import { getStoredSubjectPacks } from './offlineContent';
import type { ConfidenceLevel, QuestionType } from './reasoningEngine';

export interface UserMemory {
  firstSeen: string;
  lastSeen: string;
  totalSessions: number;
  totalQuestionsAsked: number;
  totalSuccessfulAnswers: number;
  favoriteSubjects: string[];
  weakSubjects: string[];
  strongTopics: string[];
  weakTopics: string[];
  studyStreak: number;
  lastStudyDate: string;
  longestStreak: number;
  downloadedSubjects: string[];
  preferredQuestionTypes: string[];
  averageSessionLength: number;
  totalStudyTimeMinutes: number;
}

export interface ConversationMemory {
  id: string;
  timestamp: string;
  question: string;
  answer: string;
  topic: string;
  subject: string;
  questionType: string;
  wasSuccessful: boolean;
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface TopicMastery {
  topic: string;
  subject: string;
  timesAsked: number;
  timesAnsweredCorrectly: number;
  lastAsked: string;
  masteryLevel: 'notStarted' | 'beginner' | 'developing' | 'confident' | 'mastered';
  quizzesTaken: number;
  quizAvgScore: number;
}

export interface PatternMemory {
  studyTimes: string[];
  averageStudyHour: number;
  mostProductiveDay: string;
  subjectRotation: string[];
  sessionLengths: number[];
  currentSessionStart?: string;
  currentSessionLastActivity?: string;
  currentSessionTopics?: string[];
  currentSessionSubjects?: string[];
  currentSessionQuestions?: number;
  currentSessionSuccessfulAnswers?: number;
  currentSessionFailedAnswers?: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  unlockedAt: string;
  icon: string;
}

interface ReviewReminder {
  topic: string;
  subject: string;
  lastStudiedAt: string;
}

interface MemoryEnhancementInput {
  question: string;
  responseText: string;
  topic: string;
  subject: string;
  questionType: QuestionType;
  confidence: ConfidenceLevel;
  messages: StoredChatMessage[];
}

interface MemoryEnhancementResult {
  text: string;
  unlockedAchievements: Achievement[];
}

interface MemorySummary {
  userMemory: UserMemory;
  topTopics: { topic: string; count: number }[];
  strongestSubjects: string[];
  weakestSubjects: string[];
  achievements: Achievement[];
  dueReviews: ReviewReminder[];
}

const USER_MEMORY_KEY = 'user_memory';
const CONVERSATION_MEMORY_KEY = 'conversation_memory';
const MASTERY_MEMORY_KEY = 'mastery_memory';
const PATTERN_MEMORY_KEY = 'pattern_memory';
const ACHIEVEMENT_MEMORY_KEY = 'achievement_memory';
const REVIEW_REMINDERS_KEY = 'review_reminders';
const SESSION_TIMEOUT_MS = 90 * 60 * 1000;

function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function toDayKey(timestamp: string) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function readJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function createDefaultUserMemory(nowIso: string): UserMemory {
  return {
    firstSeen: nowIso,
    lastSeen: nowIso,
    totalSessions: 0,
    totalQuestionsAsked: 0,
    totalSuccessfulAnswers: 0,
    favoriteSubjects: [],
    weakSubjects: [],
    strongTopics: [],
    weakTopics: [],
    studyStreak: 1,
    lastStudyDate: toDayKey(nowIso),
    longestStreak: 1,
    downloadedSubjects: [],
    preferredQuestionTypes: [],
    averageSessionLength: 0,
    totalStudyTimeMinutes: 0,
  };
}

function createDefaultPatternMemory(): PatternMemory {
  return {
    studyTimes: [],
    averageStudyHour: 0,
    mostProductiveDay: 'Unknown',
    subjectRotation: [],
    sessionLengths: [],
    currentSessionTopics: [],
    currentSessionSubjects: [],
    currentSessionQuestions: 0,
    currentSessionSuccessfulAnswers: 0,
    currentSessionFailedAnswers: 0,
  };
}

async function loadAllMemory(nowIso: string) {
  const [userRaw, conversationRaw, masteryRaw, patternRaw, achievementRaw, reviewRaw] = await Promise.all([
    AsyncStorage.getItem(USER_MEMORY_KEY),
    AsyncStorage.getItem(CONVERSATION_MEMORY_KEY),
    AsyncStorage.getItem(MASTERY_MEMORY_KEY),
    AsyncStorage.getItem(PATTERN_MEMORY_KEY),
    AsyncStorage.getItem(ACHIEVEMENT_MEMORY_KEY),
    AsyncStorage.getItem(REVIEW_REMINDERS_KEY),
  ]);

  return {
    userMemory: readJson<UserMemory>(userRaw, createDefaultUserMemory(nowIso)),
    conversations: readJson<ConversationMemory[]>(conversationRaw, []),
    mastery: readJson<TopicMastery[]>(masteryRaw, []),
    patterns: readJson<PatternMemory>(patternRaw, createDefaultPatternMemory()),
    achievements: readJson<Achievement[]>(achievementRaw, []),
    reviews: readJson<ReviewReminder[]>(reviewRaw, []),
  };
}

function simplifyText(text: string) {
  const clean = text
    .replace(/\btherefore\b/gi, 'so')
    .replace(/\bhowever\b/gi, 'but')
    .replace(/\bapproximately\b/gi, 'about')
    .replace(/\butilize\b/gi, 'use')
    .replace(/\s+/g, ' ')
    .trim();

  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  return sentences.slice(0, 3).map((sentence) => sentence.split(/\s+/).slice(0, 14).join(' ')).join('. ') + (sentences.length > 0 ? '.' : '');
}

function getLastAssistantReply(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'ai')?.text ?? '';
}

function getQuestionEmotion(question: string) {
  const normalized = normalizeText(question);
  if (/^[A-Z\s?!]+$/.test(question) && /[A-Z]/.test(question)) return 'frustrated';
  if (/\?\?\?+/.test(question)) return 'confused';
  if (/^(what|huh|why|help|ok)\??$/i.test(normalized) || /\b(i dont get it|i don't get it|this makes no sense)\b/i.test(normalized)) return 'confused';
  if (/\b(easy|simple|basics|beginner)\b/i.test(normalized)) return 'simple';
  if (/\b(more|deeper|advanced|detail|harder)\b/i.test(normalized)) return 'advanced';
  return 'neutral';
}

function getMasteryLevel(mastery: TopicMastery) {
  if (mastery.quizAvgScore >= 90 && mastery.quizzesTaken >= 2) return 'mastered' as const;
  if (mastery.timesAsked >= 6 || mastery.quizAvgScore > 70) return 'confident' as const;
  if (mastery.timesAsked >= 3 || mastery.quizzesTaken >= 1) return 'developing' as const;
  if (mastery.timesAsked >= 1) return 'beginner' as const;
  return 'notStarted' as const;
}

function getMasteryMessage(level: TopicMastery['masteryLevel'], topic: string) {
  if (level === 'developing') return 'You are developing a solid understanding here. Want a quick quiz after this?';
  if (level === 'confident') return 'You know this well. Want a harder question?';
  if (level === 'mastered') return `You have mastered ${topic}. Here is something more advanced related to it.`;
  return '';
}

function getConversationReference(conversations: ConversationMemory[], topic: string, subject: string) {
  const normalizedTopic = normalizeText(topic);
  const exact = conversations.find((item) => normalizeText(item.topic) === normalizedTopic);
  if (exact) {
    const angle = exact.answer.split(/(?<=[.!?])\s+/)[0]?.trim() ?? exact.topic;
    return `Last time you asked about this I mentioned ${angle}. Here is more detail on that.`;
  }

  const related = conversations.find((item) => normalizeText(item.subject) === normalizeText(subject) && normalizeText(item.topic) !== normalizedTopic);
  if (related) {
    return `${topic} connects to ${related.topic}, which you studied before.`;
  }

  return '';
}

function getReviewPrompt(reviews: ReviewReminder[], nowIso: string) {
  const now = new Date(nowIso).getTime();
  for (const review of reviews) {
    const diffDays = Math.floor((now - new Date(review.lastStudiedAt).getTime()) / (24 * 60 * 60 * 1000));
    if (diffDays === 14) return `It has been 2 weeks since you studied ${review.topic}. You might want to revisit it.`;
    if (diffDays === 7) return `You studied ${review.topic} 7 days ago. A quick review will help you remember it.`;
    if (diffDays === 3) return `You studied ${review.topic} 3 days ago. A short review would help keep it fresh.`;
    if (diffDays === 1) return `You studied ${review.topic} yesterday. Want a quick review?`;
  }
  return '';
}

function updateReviewReminders(reviews: ReviewReminder[], topic: string, subject: string, nowIso: string) {
  const normalizedTopic = normalizeText(topic);
  const updated = [
    { topic, subject, lastStudiedAt: nowIso },
    ...reviews.filter((item) => normalizeText(item.topic) !== normalizedTopic),
  ].slice(0, 120);
  return updated;
}

function updateStreak(userMemory: UserMemory, nowIso: string) {
  const today = toDayKey(nowIso);
  const previousDay = new Date(`${userMemory.lastStudyDate}T00:00:00.000Z`).getTime();
  const currentDay = new Date(`${today}T00:00:00.000Z`).getTime();
  const diffDays = Math.round((currentDay - previousDay) / (24 * 60 * 60 * 1000));

  if (userMemory.lastStudyDate === today) {
    return;
  }

  if (diffDays === 1) {
    userMemory.studyStreak += 1;
  } else {
    userMemory.studyStreak = 1;
  }

  userMemory.lastStudyDate = today;
  userMemory.longestStreak = Math.max(userMemory.longestStreak, userMemory.studyStreak);
}

function finalizePatternSession(patterns: PatternMemory, userMemory: UserMemory, nowIso: string) {
  if (!patterns.currentSessionStart) {
    return;
  }

  const durationMinutes = Math.max(
    1,
    Math.round((new Date(patterns.currentSessionLastActivity ?? nowIso).getTime() - new Date(patterns.currentSessionStart).getTime()) / 60000)
  );

  patterns.sessionLengths = [...patterns.sessionLengths, durationMinutes].slice(-50);
  patterns.currentSessionStart = undefined;
  patterns.currentSessionLastActivity = undefined;
  patterns.currentSessionTopics = [];
  patterns.currentSessionSubjects = [];
  patterns.currentSessionQuestions = 0;
  patterns.currentSessionSuccessfulAnswers = 0;
  patterns.currentSessionFailedAnswers = 0;

  userMemory.totalSessions += 1;
  userMemory.totalStudyTimeMinutes += durationMinutes;
  userMemory.averageSessionLength = Math.round(userMemory.totalStudyTimeMinutes / Math.max(userMemory.totalSessions, 1));
}

function ensurePatternSession(patterns: PatternMemory, userMemory: UserMemory, nowIso: string) {
  if (!patterns.currentSessionStart) {
    patterns.currentSessionStart = nowIso;
    patterns.currentSessionLastActivity = nowIso;
    updateStreak(userMemory, nowIso);
    return;
  }

  const gap = new Date(nowIso).getTime() - new Date(patterns.currentSessionLastActivity ?? nowIso).getTime();
  if (gap > SESSION_TIMEOUT_MS) {
    finalizePatternSession(patterns, userMemory, nowIso);
    patterns.currentSessionStart = nowIso;
    patterns.currentSessionLastActivity = nowIso;
    updateStreak(userMemory, nowIso);
  }
}

function updatePatternStats(patterns: PatternMemory, subject: string, nowIso: string, wasSuccessful: boolean) {
  patterns.currentSessionLastActivity = nowIso;
  patterns.currentSessionTopics = patterns.currentSessionTopics ?? [];
  patterns.currentSessionSubjects = patterns.currentSessionSubjects ?? [];
  patterns.currentSessionQuestions = (patterns.currentSessionQuestions ?? 0) + 1;
  patterns.currentSessionSuccessfulAnswers = (patterns.currentSessionSuccessfulAnswers ?? 0) + (wasSuccessful ? 1 : 0);
  patterns.currentSessionFailedAnswers = (patterns.currentSessionFailedAnswers ?? 0) + (wasSuccessful ? 0 : 1);
  patterns.currentSessionSubjects = [...patterns.currentSessionSubjects, subject].slice(-20);

  const date = new Date(nowIso);
  patterns.studyTimes = [...patterns.studyTimes, nowIso].slice(-100);
  patterns.averageStudyHour = Math.round(
    patterns.studyTimes.reduce((total, timestamp) => total + new Date(timestamp).getHours(), 0) / Math.max(patterns.studyTimes.length, 1)
  );

  const dayCounts = patterns.studyTimes.reduce<Record<string, number>>((result, timestamp) => {
    const day = new Date(timestamp).toLocaleDateString('en-US', { weekday: 'long' });
    result[day] = (result[day] ?? 0) + 1;
    return result;
  }, {});
  patterns.mostProductiveDay = Object.entries(dayCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Unknown';
  patterns.subjectRotation = [...patterns.subjectRotation, subject].slice(-20);

  if (date.getHours() >= 22) {
    patterns.subjectRotation = patterns.subjectRotation;
  }
}

function upsertMastery(masteryList: TopicMastery[], topic: string, subject: string, questionType: QuestionType, nowIso: string, successful: boolean, responseText: string) {
  const normalizedTopic = normalizeText(topic);
  const existing = masteryList.find((item) => normalizeText(item.topic) === normalizedTopic);
  const quizScore = questionType === 'quiz' ? (/<tap to reveal>/.test(responseText) ? 100 : 0) : null;

  const next: TopicMastery = existing
    ? {
        ...existing,
        timesAsked: existing.timesAsked + 1,
        timesAnsweredCorrectly: existing.timesAnsweredCorrectly + (successful ? 1 : 0),
        lastAsked: nowIso,
        quizzesTaken: existing.quizzesTaken + (questionType === 'quiz' ? 1 : 0),
        quizAvgScore:
          quizScore === null
            ? existing.quizAvgScore
            : Math.round(((existing.quizAvgScore * existing.quizzesTaken) + quizScore) / Math.max(existing.quizzesTaken + 1, 1)),
        masteryLevel: existing.masteryLevel,
      }
    : {
        topic,
        subject,
        timesAsked: 1,
        timesAnsweredCorrectly: successful ? 1 : 0,
        lastAsked: nowIso,
        masteryLevel: 'beginner',
        quizzesTaken: questionType === 'quiz' ? 1 : 0,
        quizAvgScore: quizScore ?? 0,
      };

  next.masteryLevel = getMasteryLevel(next);

  return [
    next,
    ...masteryList.filter((item) => normalizeText(item.topic) !== normalizedTopic),
  ].slice(0, 200);
}

function updateUserProfile(
  userMemory: UserMemory,
  conversations: ConversationMemory[],
  mastery: TopicMastery[],
  questionType: QuestionType,
  successful: boolean,
  downloadedSubjects: string[],
  nowIso: string
) {
  userMemory.lastSeen = nowIso;
  userMemory.totalQuestionsAsked += 1;
  userMemory.totalSuccessfulAnswers += successful ? 1 : 0;
  userMemory.downloadedSubjects = downloadedSubjects;

  const subjectCounts = conversations.reduce<Record<string, number>>((result, item) => {
    result[item.subject] = (result[item.subject] ?? 0) + 1;
    return result;
  }, {});
  const sortedSubjects = Object.entries(subjectCounts).sort((a, b) => b[1] - a[1]).map(([subject]) => subject);
  userMemory.favoriteSubjects = sortedSubjects.slice(0, 3);
  userMemory.weakSubjects = [...mastery]
    .filter((item) => item.masteryLevel === 'beginner' || item.masteryLevel === 'developing')
    .map((item) => item.subject)
    .filter((value, index, array) => array.indexOf(value) === index)
    .slice(0, 3);
  userMemory.strongTopics = mastery.filter((item) => item.masteryLevel === 'confident' || item.masteryLevel === 'mastered').map((item) => item.topic).slice(0, 5);
  userMemory.weakTopics = mastery.filter((item) => item.masteryLevel === 'beginner' || item.masteryLevel === 'developing').map((item) => item.topic).slice(0, 5);

  const typeCounts = conversations.reduce<Record<string, number>>((result, item) => {
    result[item.questionType] = (result[item.questionType] ?? 0) + 1;
    return result;
  }, {});
  userMemory.preferredQuestionTypes = Object.entries(typeCounts).sort((a, b) => b[1] - a[1]).map(([type]) => type).slice(0, 3);

  if (!userMemory.firstSeen) {
    userMemory.firstSeen = nowIso;
  }
}

function unlockAchievement(
  achievements: Achievement[],
  unlocked: Achievement[],
  title: string,
  description: string,
  icon: string,
  nowIso: string
) {
  if (achievements.some((item) => item.title === title)) {
    return achievements;
  }

  const achievement: Achievement = {
    id: createId(),
    title,
    description,
    unlockedAt: nowIso,
    icon,
  };

  unlocked.push(achievement);
  return [achievement, ...achievements];
}

function evaluateAchievements(
  achievements: Achievement[],
  unlocked: Achievement[],
  userMemory: UserMemory,
  mastery: TopicMastery[],
  patterns: PatternMemory,
  nowIso: string
) {
  let next = achievements;
  const currentHour = new Date(nowIso).getHours();
  const currentSessionMinutes = patterns.currentSessionStart
    ? Math.round((new Date(nowIso).getTime() - new Date(patterns.currentSessionStart).getTime()) / 60000)
    : 0;
  const subjectCount = userMemory.favoriteSubjects.length + userMemory.weakSubjects.filter((subject) => !userMemory.favoriteSubjects.includes(subject)).length;

  if (userMemory.totalQuestionsAsked >= 1) next = unlockAchievement(next, unlocked, 'First Question', 'Asked your first question.', '🎉', nowIso);
  if (userMemory.totalQuestionsAsked >= 10) next = unlockAchievement(next, unlocked, 'Knowledge Seeker', 'Asked 10 questions.', '📚', nowIso);
  if (userMemory.totalQuestionsAsked >= 50) next = unlockAchievement(next, unlocked, 'Study Veteran', 'Asked 50 questions.', '🏅', nowIso);
  if (subjectCount >= 3) next = unlockAchievement(next, unlocked, 'Subject Explorer', 'Studied 3 different subjects.', '🧭', nowIso);
  if (userMemory.downloadedSubjects.length >= 3) next = unlockAchievement(next, unlocked, 'Pack Collector', 'Downloaded 3 subject packs.', '📦', nowIso);
  if (mastery.some((item) => item.quizAvgScore === 100 && item.quizzesTaken >= 1)) next = unlockAchievement(next, unlocked, 'Quiz Master', 'Scored 100 percent on a quiz.', '🧠', nowIso);
  if (userMemory.studyStreak >= 3) next = unlockAchievement(next, unlocked, 'Study Streak 3', 'Studied 3 days in a row.', '🔥', nowIso);
  if (userMemory.studyStreak >= 7) next = unlockAchievement(next, unlocked, 'Study Streak 7', 'Studied 7 days in a row.', '🌟', nowIso);
  if (mastery.some((item) => item.masteryLevel === 'mastered')) next = unlockAchievement(next, unlocked, 'Topic Master', 'Mastered a topic.', '👑', nowIso);
  if (currentHour >= 22) next = unlockAchievement(next, unlocked, 'Night Owl', 'Studied after 10pm.', '🌙', nowIso);
  if (currentHour < 7) next = unlockAchievement(next, unlocked, 'Early Bird', 'Studied before 7am.', '🌅', nowIso);
  if (currentSessionMinutes >= 120) next = unlockAchievement(next, unlocked, 'Marathon Student', 'Studied for more than 2 hours in one session.', '🏃', nowIso);

  return next;
}

async function getDownloadedSubjects() {
  const packs = await getStoredSubjectPacks();
  return packs.map((pack) => pack.label);
}

export async function getMasteryInsight(topic: string) {
  const raw = await AsyncStorage.getItem(MASTERY_MEMORY_KEY);
  const mastery = readJson<TopicMastery[]>(raw, []);
  const item = mastery.find((entry) => normalizeText(entry.topic) === normalizeText(topic));
  if (!item) {
    return { level: 'notStarted' as const, message: '' };
  }

  return { level: item.masteryLevel, message: getMasteryMessage(item.masteryLevel, item.topic) };
}

export async function getConversationMemoryBridge(topic: string, subject: string) {
  const raw = await AsyncStorage.getItem(CONVERSATION_MEMORY_KEY);
  const conversations = readJson<ConversationMemory[]>(raw, []);
  return getConversationReference(conversations, topic, subject);
}

export async function getMemoryGreeting() {
  const nowIso = new Date().toISOString();
  const { userMemory, patterns, reviews } = await loadAllMemory(nowIso);
  const lastSeenDays = Math.floor((Date.now() - new Date(userMemory.lastSeen).getTime()) / (24 * 60 * 60 * 1000));
  const reviewPrompt = getReviewPrompt(reviews, nowIso);

  if (lastSeenDays >= 3) {
    return `You have not studied in ${lastSeenDays} days. Your streak was ${userMemory.studyStreak} days. Want to get back on track?`;
  }

  if (userMemory.studyStreak >= 3) {
    return `You have studied ${userMemory.studyStreak} days in a row! Keep it up.`;
  }

  if (reviewPrompt) {
    return reviewPrompt;
  }

  if (patterns.studyTimes.length >= 3) {
    return 'You usually study around this time. Ready to continue?';
  }

  return null;
}

export async function enhanceResponseWithMemory(input: MemoryEnhancementInput): Promise<MemoryEnhancementResult> {
  const nowIso = new Date().toISOString();
  const { userMemory, conversations, mastery, patterns, achievements, reviews } = await loadAllMemory(nowIso);
  const downloadedSubjects = await getDownloadedSubjects();
  const successful = input.confidence !== 'LOW';
  const isFarewellConversation = input.questionType === 'conversation' && /\b(bye|goodbye|see you|later)\b/i.test(input.question);
  const shouldKeepConversationPlain = input.questionType === 'conversation' && !isFarewellConversation;
  const emotion = getQuestionEmotion(input.question);
  const previousAnswer = getLastAssistantReply(input.messages);
  const existingConversation = conversations.find((item) => normalizeText(item.question) === normalizeText(input.question));

  ensurePatternSession(patterns, userMemory, nowIso);
  updatePatternStats(patterns, input.subject, nowIso, successful);

  let text = input.responseText;
  const additions: string[] = [];

  if (!shouldKeepConversationPlain && emotion === 'frustrated') {
    text = `Let me break this down more clearly for you.\n\n${simplifyText(text)}`;
  } else if (!shouldKeepConversationPlain && emotion === 'confused') {
    const base = previousAnswer ? simplifyText(previousAnswer) : simplifyText(text);
    text = `Let me try explaining that differently.\n\n${base}`;
  } else if (!shouldKeepConversationPlain && emotion === 'simple') {
    text = `Let me keep this simple.\n\n${simplifyText(text)}`;
  } else if (!shouldKeepConversationPlain && emotion === 'advanced') {
    additions.push('You want more depth, so I am giving you a more advanced angle on this.');
  }

  if (!shouldKeepConversationPlain && existingConversation) {
    additions.push('You asked about this before. I am giving you a new angle instead of repeating the same answer.');
    const oldAngle = existingConversation.answer.split(/(?<=[.!?])\s+/)[0]?.trim();
    if (oldAngle) {
      additions.push(`Before, I focused on ${oldAngle}. This time I am adding a little more depth.`);
    }
  }

  const nextMastery = shouldKeepConversationPlain
    ? mastery
    : upsertMastery(mastery, input.topic, input.subject, input.questionType, nowIso, successful, text);

  const nextConversation: ConversationMemory = {
    id: createId(),
    timestamp: nowIso,
    question: input.question,
    answer: text,
    topic: input.topic,
    subject: input.subject,
    questionType: input.questionType,
    wasSuccessful: successful,
    confidenceLevel: input.confidence,
  };
  const nextConversations = [nextConversation, ...conversations].slice(0, 50);

  const nextReviews = shouldKeepConversationPlain ? reviews : updateReviewReminders(reviews, input.topic, input.subject, nowIso);
  updateUserProfile(userMemory, nextConversations, nextMastery, input.questionType, successful, downloadedSubjects, nowIso);

  if (/\b(bye|goodbye|see you|later)\b/i.test(input.question)) {
    finalizePatternSession(patterns, userMemory, nowIso);
  }

  const unlocked: Achievement[] = [];
  const nextAchievements = evaluateAchievements(achievements, unlocked, userMemory, nextMastery, patterns, nowIso);

  await Promise.all([
    AsyncStorage.setItem(USER_MEMORY_KEY, JSON.stringify(userMemory)),
    AsyncStorage.setItem(CONVERSATION_MEMORY_KEY, JSON.stringify(nextConversations)),
    AsyncStorage.setItem(MASTERY_MEMORY_KEY, JSON.stringify(nextMastery)),
    AsyncStorage.setItem(PATTERN_MEMORY_KEY, JSON.stringify(patterns)),
    AsyncStorage.setItem(ACHIEVEMENT_MEMORY_KEY, JSON.stringify(nextAchievements)),
    AsyncStorage.setItem(REVIEW_REMINDERS_KEY, JSON.stringify(nextReviews)),
  ]);

  if (additions.length > 0) {
    text = `${text}\n\n${additions.join('\n\n')}`;
  }

  return {
    text,
    unlockedAchievements: unlocked,
  };
}

export async function getMemorySummary(): Promise<MemorySummary> {
  const nowIso = new Date().toISOString();
  const { userMemory, conversations, mastery, achievements, reviews } = await loadAllMemory(nowIso);
  const topicCounts = conversations.reduce<Record<string, number>>((result, item) => {
    result[item.topic] = (result[item.topic] ?? 0) + 1;
    return result;
  }, {});

  const topTopics = Object.entries(topicCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([topic, count]) => ({ topic, count }));

  return {
    userMemory,
    topTopics,
    strongestSubjects: userMemory.favoriteSubjects.slice(0, 3),
    weakestSubjects: userMemory.weakSubjects.slice(0, 3),
    achievements,
    dueReviews: reviews.filter((review) => {
      const diffDays = Math.floor((Date.now() - new Date(review.lastStudiedAt).getTime()) / (24 * 60 * 60 * 1000));
      return diffDays >= 1;
    }),
  };
}
