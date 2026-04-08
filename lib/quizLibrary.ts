import AsyncStorage from '@react-native-async-storage/async-storage';

export const QUIZ_LIBRARY_KEY = 'quiz_library';

export interface QuizQuestionRecord {
  question: string;
  options: string[];
  answer: string;
}

export interface SavedQuiz {
  id: string;
  title: string;
  questions: QuizQuestionRecord[];
  createdAt: string;
  createdWith: 'ai' | 'manual';
}

function isSavedQuiz(value: unknown): value is SavedQuiz {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<SavedQuiz>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.createdAt === 'string' &&
    (candidate.createdWith === 'ai' || candidate.createdWith === 'manual' || candidate.createdWith === undefined) &&
    Array.isArray(candidate.questions) &&
    candidate.questions.every(
      (question) =>
        question &&
        typeof question.question === 'string' &&
        Array.isArray(question.options) &&
        question.options.length === 4 &&
        question.options.every((option) => typeof option === 'string') &&
        typeof question.answer === 'string'
    )
  );
}

export async function getSavedQuizzes() {
  const raw = await AsyncStorage.getItem(QUIZ_LIBRARY_KEY);
  if (!raw) {
    return [] as SavedQuiz[];
  }

  try {
    const parsed = JSON.parse(raw) as unknown[];
    return (Array.isArray(parsed)
      ? parsed
          .filter(isSavedQuiz)
          .map((quiz) => ({
            ...quiz,
            createdWith: quiz.createdWith === 'manual' ? 'manual' : 'ai',
          }))
      : []) as SavedQuiz[];
  } catch {
    return [] as SavedQuiz[];
  }
}

export async function saveQuizToLibrary(newQuiz: SavedQuiz) {
  const existing = await getSavedQuizzes();
  const updated = [newQuiz, ...existing.filter((quiz) => quiz.id !== newQuiz.id)];
  await AsyncStorage.setItem(QUIZ_LIBRARY_KEY, JSON.stringify(updated));
  return updated;
}

export async function deleteQuizFromLibrary(id: string) {
  const existing = await getSavedQuizzes();
  const updated = existing.filter((quiz) => quiz.id !== id);
  await AsyncStorage.setItem(QUIZ_LIBRARY_KEY, JSON.stringify(updated));
  return updated;
}
