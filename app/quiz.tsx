import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { requestBestOnlineAi } from '../lib/ai';
import { getAppConnectivityMode, type AppConnectivityMode } from '../lib/appMode';
import { exportQuizResultsAsPdf, exportQuizResultsAsText } from '../lib/exportStudyData';
import { buildMemoryContextText, recordStudyActivity } from '../lib/memoryEngine';
import { searchNotebookContext } from '../lib/notebook';
import { searchSubjectPackContext } from '../lib/offlineContent';
import { generateOfflineQuizQuestions } from '../lib/offlineQuizEngine';
import { generateWithOnDeviceMiniModel } from '../lib/onDeviceMiniModel';
import { deleteQuizFromLibrary, getSavedQuizzes, saveQuizToLibrary, type QuizQuestionRecord, type SavedQuiz } from '../lib/quizLibrary';
import { buildQuizRecommendations } from '../lib/quizRecommendations';
import { SUBJECT_CATALOG } from '../lib/subjectPacks';
import { useAppTheme } from '../lib/themeEngine';
import { QUIZ_AD_REWARD, canGenerateQuizQuestions, consumeQuizCredits, getUsageSnapshot, rewardQuizCredits } from '../lib/usage';
import { useAppDialog } from '../lib/useAppDialog';
import { useOfflineAiStatus } from '../lib/useOfflineAiStatus';

type Screen = 'home' | 'generating' | 'taking' | 'results' | 'library';
type QuizCreatorMode = 'ai' | 'manual';
type ManualDraftQuestion = { id: string; question: string; options: string[]; answerIndex: number };

const SUBJECT_OPTIONS = SUBJECT_CATALOG.map((subject) => subject.label).sort((a, b) => a.localeCompare(b));
const KEYBOARD_OFFSET = Platform.select({ ios: 0, android: 0, default: 0 });

function createManualDraftQuestion(): ManualDraftQuestion {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, question: '', options: ['', '', '', ''], answerIndex: 0 };
}

function isQuestion(value: unknown): value is QuizQuestionRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as QuizQuestionRecord;
  return typeof candidate.question === 'string' && Array.isArray(candidate.options) && candidate.options.length === 4 && candidate.options.every((option) => typeof option === 'string' && option.trim()) && typeof candidate.answer === 'string' && candidate.options.includes(candidate.answer);
}

function extractQuestions(raw: string): QuizQuestionRecord[] {
  const cleaned = raw.replace(/```json|```/g, '').trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  const parsed = JSON.parse(match ? match[0] : cleaned);
  if (!Array.isArray(parsed)) throw new Error('Quiz response was not a question list.');
  const questions = parsed.filter(isQuestion);
  if (questions.length === 0) throw new Error('Quiz response did not contain valid questions.');
  return questions;
}

function normalizeManualQuestions(drafts: ManualDraftQuestion[]) {
  return drafts.map((draft) => ({ question: draft.question.trim(), options: draft.options.map((option) => option.trim()), answer: draft.options[draft.answerIndex]?.trim() || '' }));
}

export default function QuizScreen() {
  const { colors } = useAppTheme();
  const [screen, setScreen] = useState<Screen>('home');
  const [creatorMode, setCreatorMode] = useState<QuizCreatorMode>('ai');
  const [topic, setTopic] = useState('');
  const [numQuestions, setNumQuestions] = useState('5');
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [subjectSearch, setSubjectSearch] = useState('');
  const [quiz, setQuiz] = useState<SavedQuiz | null>(null);
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [score, setScore] = useState(0);
  const [library, setLibrary] = useState<SavedQuiz[]>([]);
  const [connectivityMode, setConnectivityMode] = useState<AppConnectivityMode>('online');
  const [manualTitle, setManualTitle] = useState('');
  const [manualQuestions, setManualQuestions] = useState<ManualDraftQuestion[]>([createManualDraftQuestion()]);
  const [answerExplanation, setAnswerExplanation] = useState('');
  const [explanationLoading, setExplanationLoading] = useState(false);
  const { showDialog, dialogNode } = useAppDialog();
  const offlineAi = useOfflineAiStatus();

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bgPrimary },
    content: { padding: 20, paddingBottom: 36 },
    centered: { flex: 1, backgroundColor: colors.bgPrimary, alignItems: 'center', justifyContent: 'center', padding: 30 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    flexBtn: { flex: 1 },
    title: { color: colors.textPrimary, fontSize: 24, fontWeight: '800', marginBottom: 6 },
    sub: { color: colors.textTertiary, fontSize: 14, lineHeight: 21, marginBottom: 14 },
    label: { color: colors.textTertiary, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 },
    card: { backgroundColor: colors.cardBg, borderRadius: 20, borderWidth: 1, borderColor: colors.borderSecondary, padding: 14, marginBottom: 12 },
    cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800', marginBottom: 8 },
    input: { backgroundColor: colors.inputBg, borderRadius: 14, borderWidth: 1, borderColor: colors.borderDefault, color: colors.textPrimary, fontSize: 14, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 10 },
    multiInput: { minHeight: 84, textAlignVertical: 'top' },
    optionInput: { flex: 1, marginBottom: 0 },
    optionEditorRow: { marginBottom: 8 },
    subjectField: { backgroundColor: colors.buttonBg, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, borderWidth: 1, borderColor: colors.borderDefault, marginBottom: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    subjectFieldText: { color: colors.textPrimary, fontSize: 15, flex: 1 },
    subjectFieldPlaceholder: { color: colors.textTertiary },
    subjectFieldArrow: { color: colors.textTertiary, fontSize: 14, fontWeight: '700' },
    readyBadge: { alignSelf: 'flex-start', borderRadius: 999, backgroundColor: colors.statusSuccessBg, borderWidth: 1, borderColor: colors.statusSuccessBorder, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 12 },
    readyBadgeText: { color: colors.statusSuccessText, fontSize: 11, fontWeight: '800' },
    noticeCard: { backgroundColor: colors.statusWarningBg, borderRadius: 16, borderWidth: 1, borderColor: colors.statusWarningBorder, padding: 12, marginBottom: 14 },
    noticeText: { color: colors.statusWarningText, fontSize: 12, lineHeight: 18 },
    modeBtn: { flex: 1, borderRadius: 999, borderWidth: 1, borderColor: colors.borderSecondary, backgroundColor: colors.cardBg, paddingVertical: 12, alignItems: 'center', marginBottom: 14 },
    modeBtnActive: { backgroundColor: colors.accentPrimary, borderColor: colors.accentPrimary },
    modeBtnText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13 },
    modeBtnTextActive: { color: colors.textPrimary },
    primaryBtn: { backgroundColor: colors.accentPrimary, borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginTop: 10 },
    primaryBtnText: { color: colors.textPrimary, fontSize: 15, fontWeight: '800' },
    secondaryBtn: { backgroundColor: colors.buttonBg, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', borderWidth: 1, borderColor: colors.borderDefault, marginTop: 10 },
    secondaryBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
    smallPill: { borderRadius: 999, borderWidth: 1, borderColor: colors.borderSecondary, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: colors.cardBg },
    smallPillActive: { backgroundColor: colors.statusSuccessBg, borderColor: colors.statusSuccessBorder },
    smallPillText: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
    smallPillTextActive: { color: colors.statusSuccessText },
    generatingText: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginTop: 20 },
    progressBar: { height: 4, backgroundColor: colors.borderDefault, borderRadius: 2, marginBottom: 16 },
    progressFill: { height: 4, backgroundColor: colors.accentPrimary, borderRadius: 2 },
    question: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', lineHeight: 26, marginBottom: 20 },
    optionBtn: { backgroundColor: colors.buttonBg, borderRadius: 12, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: colors.borderDefault },
    optionCorrect: { backgroundColor: colors.statusSuccessBg, borderColor: colors.statusSuccessBorder },
    optionWrong: { backgroundColor: colors.statusErrorBg, borderColor: colors.statusErrorBorder },
    optionText: { color: colors.textPrimary, fontSize: 15 },
    explanationCard: { backgroundColor: colors.buttonBg, borderRadius: 16, borderWidth: 1, borderColor: colors.borderDefault, padding: 14, marginTop: 8, marginBottom: 8 },
    explanationTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '800', marginBottom: 8 },
    explanationText: { color: colors.textSecondary, fontSize: 13, lineHeight: 20 },
    resultBadge: { color: colors.accentPrimary, fontSize: 14, fontWeight: '800', letterSpacing: 1, marginBottom: 12, marginTop: 10, textTransform: 'uppercase' },
    resultScore: { color: colors.textPrimary, fontSize: 48, fontWeight: '800' },
    resultPct: { color: colors.accentPrimary, fontSize: 22, fontWeight: '700', marginBottom: 8 },
    recommendationRow: { paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.borderDefault },
    recommendationTopic: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: 4 },
    recommendationReason: { color: colors.textSecondary, fontSize: 13, lineHeight: 20 },
    backBtn: { padding: 20, paddingBottom: 8 },
    link: { color: colors.accentPrimary, fontSize: 15, fontWeight: '700' },
    linkDanger: { color: colors.statusErrorText, fontSize: 13, fontWeight: '700' },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.64)', justifyContent: 'center', padding: 20 },
    modalCard: { backgroundColor: colors.bgSecondary, borderRadius: 20, borderWidth: 1, borderColor: colors.borderDefault, padding: 18, maxHeight: '80%' },
    modalTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: '800', marginBottom: 14 },
    modalList: { marginTop: 4, flexGrow: 0 },
    subjectOption: { backgroundColor: colors.buttonBg, borderRadius: 12, borderWidth: 1, borderColor: colors.borderDefault, paddingHorizontal: 14, paddingVertical: 13 },
    subjectOptionText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  }), [colors]);

  const filteredSubjects = SUBJECT_OPTIONS.filter((subject) => subject.toLowerCase().includes(subjectSearch.trim().toLowerCase()));
  const recommendations = useMemo(() => quiz ? buildQuizRecommendations({ quizTitle: quiz.title, questions: quiz.questions, answers }) : [], [answers, quiz]);

  useEffect(() => {
    getSavedQuizzes().then(setLibrary).catch(() => setLibrary([]));
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      let active = true;
      Promise.all([getAppConnectivityMode(), getSavedQuizzes()]).then(([mode, savedQuizzes]) => {
        if (!active) return;
        setConnectivityMode(mode);
        setLibrary(savedQuizzes);
      });
      return () => {
        active = false;
      };
    }, [])
  );

  const refreshUsage = async () => getUsageSnapshot();
  const startQuiz = (nextQuiz: SavedQuiz) => {
    setQuiz(nextQuiz);
    setCurrent(0);
    setAnswers([]);
    setScore(0);
    setSelected(null);
    setAnswerExplanation('');
    setExplanationLoading(false);
    setScreen('taking');
  };

  const persistQuiz = async (newQuiz: SavedQuiz) => {
    const updated = await saveQuizToLibrary(newQuiz);
    setLibrary(updated);
  };

  const buildFallbackExplanation = useCallback(
    (question: QuizQuestionRecord, selectedAnswer: string) =>
      `The correct answer is "${question.answer}" because it best matches the question. "${selectedAnswer}" does not fit the key idea being tested here.`,
    []
  );

  const generateAnswerExplanation = useCallback(
    async (question: QuizQuestionRecord, selectedAnswer: string) => {
    if (selectedAnswer === question.answer) {
      setAnswerExplanation('');
      setExplanationLoading(false);
      return;
    }

    setExplanationLoading(true);
    setAnswerExplanation('');

    const prompt = `Question: ${question.question}

Options:
${question.options.map((option, index) => `${index + 1}. ${option}`).join('\n')}

Correct answer: ${question.answer}
Learner picked: ${selectedAnswer}

Explain briefly why the correct answer is right and why the chosen answer is not. Keep it to 2 or 3 sentences maximum.`;

    try {
      if (connectivityMode === 'online') {
        const result = await requestBestOnlineAi(
          [
            {
              role: 'system',
              content: 'You are PocketScholar quiz coach. Give a short correction in 2 or 3 sentences max.',
            },
            { role: 'user', content: prompt },
          ],
          160
        );

        if (result.ok) {
          setAnswerExplanation(result.text.trim());
          return;
        }
      } else if (!offlineAi.ready || offlineAi.downloading || offlineAi.repairing) {
        setAnswerExplanation(buildFallbackExplanation(question, selectedAnswer));
        return;
      } else {
        const result = await generateWithOnDeviceMiniModel({
          systemPrompt: 'You are PocketScholar quiz coach running on-device. Explain why the correct answer is right in no more than 3 sentences.',
          userPrompt: prompt,
          maxTokens: 120,
          temperature: 0.2,
        });

        if (result.ok) {
          setAnswerExplanation(result.text.trim());
          return;
        }
      }
    } catch {}

    setAnswerExplanation(buildFallbackExplanation(question, selectedAnswer));
    setExplanationLoading(false);
    return;
  }, [connectivityMode, buildFallbackExplanation, offlineAi.ready, offlineAi.downloading, offlineAi.repairing]);

  useEffect(() => {
    if (screen !== 'taking' || !quiz || !selected) {
      setAnswerExplanation('');
      setExplanationLoading(false);
      return;
    }

    generateAnswerExplanation(quiz.questions[current], selected).finally(() => setExplanationLoading(false));
  }, [selected, current, quiz, screen, generateAnswerExplanation]);

  const handleWatchAdForQuiz = () => showDialog({
    title: 'Watch ad to continue?',
    message: `This placeholder reward gives you +${QUIZ_AD_REWARD} quiz question credits today.`,
    actions: [{ label: 'Cancel' }, { label: 'Watch Ad', variant: 'primary', onPress: async () => {
      await rewardQuizCredits(QUIZ_AD_REWARD);
      const snapshot = await refreshUsage();
      showDialog({ title: 'Credits added', message: `${snapshot.quizRemaining} quiz questions are now available.` });
    } }],
  });

  const generateQuiz = async () => {
    if (!topic.trim()) {
      showDialog({ title: 'Missing topic', message: 'Choose or enter a topic before generating a quiz.' });
      return;
    }
    const n = Math.max(1, parseInt(numQuestions, 10) || 5);
    const snapshot = await refreshUsage();
    if (!(await canGenerateQuizQuestions(n))) {
      showDialog({
        title: 'Quiz limit reached',
        message: `You only have ${snapshot.quizRemaining} quiz question${snapshot.quizRemaining === 1 ? '' : 's'} left today. Watch an ad to unlock more questions or upgrade to Premium later.`,
        actions: [{ label: 'Not now' }, { label: 'Watch Ad', variant: 'primary', onPress: handleWatchAdForQuiz }, { label: 'Premium', variant: 'danger', onPress: () => showDialog({ title: 'Premium option added', message: 'Premium billing is not set up yet, but the upgrade path is now part of the flow.' }) }],
      });
      return;
    }

    setScreen('generating');
    try {
      let questions: QuizQuestionRecord[] = [];
      const memoryContext = await buildMemoryContextText();
      if (connectivityMode === 'offline') {
        if (offlineAi.downloading) {
          showDialog({ title: 'Offline AI downloading', message: offlineAi.downloadNotice });
          setScreen('home');
          return;
        }
        const [packContext, notebookContext] = await Promise.all([searchSubjectPackContext(topic, 8), searchNotebookContext(topic, [], 6)]);
        const combinedContext = [packContext.contextText, notebookContext.contextText].filter(Boolean).join('\n\n');
        if (!combinedContext.trim()) {
          showDialog({ title: 'Need offline study content', message: 'Download subject packs or upload notebook notes first so Offline AI can build a quiz locally.' });
          setScreen('home');
          return;
        }
        const offlineResult = await generateOfflineQuizQuestions({ topic, numQuestions: n, context: combinedContext, memoryContext });
        if (!offlineResult.ok) throw new Error(offlineResult.detail);
        questions = offlineResult.questions;
        if (/fallback quiz/i.test(offlineResult.detail)) {
          showDialog({
            title: 'Offline fallback used',
            message: 'PocketScholar built this quiz directly from your saved study material because the full local AI response was unavailable.',
          });
        }
      } else {
        const raw = await requestBestOnlineAi([
          { role: 'system', content: 'You are a quiz generator. Return ONLY a valid JSON array with no extra text, no markdown, and no backticks. Each item must have: "question" (string), "options" (array of exactly 4 strings), and "answer" (string matching one option exactly).' },
          { role: 'user', content: `Generate ${n} multiple choice questions about "${topic}" for a high school student. Learner memory: ${memoryContext || 'none'}. Keep the wording clear and the answers factual.` },
        ], 2048);
        if (!raw.ok) throw new Error(raw.reason);
        questions = extractQuestions(raw.text);
        await consumeQuizCredits(questions.length);
      }
      startQuiz({ id: Date.now().toString(), title: topic.trim(), questions, createdAt: new Date().toLocaleDateString(), createdWith: 'ai' });
      await recordStudyActivity({ topic, subject: topic, mode: 'quiz', success: true });
    } catch (error) {
      showDialog({ title: 'Quiz unavailable', message: connectivityMode === 'offline' ? 'PocketScholar could not generate that offline quiz right now. Try again after the local model finishes downloading or after adding more study content.' : `PocketScholar could not generate that quiz right now. ${error instanceof Error ? error.message : 'Please try again in a moment.'}` });
      setScreen('home');
    }
  };

  const handleSaveManualQuiz = async (startImmediately: boolean) => {
    if (!manualTitle.trim()) {
      showDialog({ title: 'Missing title', message: 'Give your custom quiz a title first.' });
      return;
    }
    const normalized = normalizeManualQuestions(manualQuestions);
    if (normalized.some((question) => !question.question || question.options.some((option) => !option) || !question.answer)) {
      showDialog({ title: 'Incomplete question', message: 'Each custom question needs a prompt, four choices, and one correct answer.' });
      return;
    }
    const newQuiz: SavedQuiz = { id: Date.now().toString(), title: manualTitle.trim(), questions: normalized, createdAt: new Date().toLocaleDateString(), createdWith: 'manual' };
    await persistQuiz(newQuiz);
    setManualTitle('');
    setManualQuestions([createManualDraftQuestion()]);
    if (startImmediately) {
      startQuiz(newQuiz);
      return;
    }
    showDialog({ title: 'Saved', message: 'Your custom quiz is now in the Quiz Library.' });
  };

  const handleNext = () => {
    if (!selected || !quiz) return;
    const nextAnswers = [...answers, selected];
    const nextScore = selected === quiz.questions[current].answer ? score + 1 : score;
    if (current + 1 >= quiz.questions.length) {
      setAnswers(nextAnswers);
      setScore(nextScore);
      recordStudyActivity({ topic: quiz.title, subject: quiz.title, mode: 'quiz', success: nextScore / Math.max(quiz.questions.length, 1) >= 0.6 }).catch(() => {});
      setScreen('results');
      return;
    }
    setAnswers(nextAnswers);
    setScore(nextScore);
    setCurrent(current + 1);
    setSelected(null);
    setAnswerExplanation('');
    setExplanationLoading(false);
  };

  const handleExportResults = () => {
    if (!quiz) return;
    showDialog({
      title: 'Export quiz results',
      message: 'Choose the format you want to share.',
      actions: [
        { label: 'Cancel' },
        { label: 'Share Text', onPress: async () => exportQuizResultsAsText({ title: quiz.title, createdWith: quiz.createdWith === 'manual' ? 'Create your own' : 'Create with AI', score, total: quiz.questions.length, questions: quiz.questions, answers, recommendations }) },
        { label: 'Share PDF', variant: 'primary', onPress: async () => exportQuizResultsAsPdf({ title: quiz.title, createdWith: quiz.createdWith === 'manual' ? 'Create your own' : 'Create with AI', score, total: quiz.questions.length, questions: quiz.questions, answers, recommendations }) },
      ],
    });
  };

  const questionCard = (draft: ManualDraftQuestion, index: number) => (
    <View key={draft.id} style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.cardTitle}>Question {index + 1}</Text>
        {manualQuestions.length > 1 ? <TouchableOpacity onPress={() => setManualQuestions((currentQuestions) => currentQuestions.filter((item) => item.id !== draft.id))}><Text style={styles.linkDanger}>Remove</Text></TouchableOpacity> : null}
      </View>
      <TextInput style={[styles.input, styles.multiInput]} value={draft.question} onChangeText={(value) => setManualQuestions((currentQuestions) => currentQuestions.map((item) => item.id === draft.id ? { ...item, question: value } : item))} placeholder="Write your question" placeholderTextColor="#8f96ad" multiline />
      {draft.options.map((option, optionIndex) => (
        <View key={`${draft.id}-${optionIndex}`} style={[styles.row, styles.optionEditorRow]}>
          <TouchableOpacity style={[styles.smallPill, draft.answerIndex === optionIndex && styles.smallPillActive]} onPress={() => setManualQuestions((currentQuestions) => currentQuestions.map((item) => item.id === draft.id ? { ...item, answerIndex: optionIndex } : item))}>
            <Text style={[styles.smallPillText, draft.answerIndex === optionIndex && styles.smallPillTextActive]}>{draft.answerIndex === optionIndex ? 'Correct' : 'Pick'}</Text>
          </TouchableOpacity>
          <TextInput style={[styles.input, styles.optionInput]} value={option} onChangeText={(value) => setManualQuestions((currentQuestions) => currentQuestions.map((item) => item.id === draft.id ? { ...item, options: item.options.map((entry, entryIndex) => entryIndex === optionIndex ? value : entry) } : item))} placeholder={`Option ${optionIndex + 1}`} placeholderTextColor="#8f96ad" />
        </View>
      ))}
    </View>
  );

  if (screen === 'home') return (
    <>
      <KeyboardAvoidingView style={styles.container} behavior="padding" keyboardVerticalOffset={KEYBOARD_OFFSET}>
        <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Quiz Studio</Text>
          <Text style={styles.sub}>{creatorMode === 'ai' ? 'Create with AI uses online AI and the local GGUF model offline.' : 'Create your own lets you write custom questions, save them, and retake them anytime.'}</Text>
          {offlineAi.ready ? <View style={styles.readyBadge}><Text style={styles.readyBadgeText}>{offlineAi.badgeLabel}</Text></View> : null}
          {offlineAi.downloading ? <View style={styles.noticeCard}><Text style={styles.noticeText}>{offlineAi.downloadNotice}</Text></View> : null}
          <View style={styles.row}>
            <TouchableOpacity style={[styles.modeBtn, creatorMode === 'ai' && styles.modeBtnActive]} onPress={() => setCreatorMode('ai')}><Text style={[styles.modeBtnText, creatorMode === 'ai' && styles.modeBtnTextActive]}>Create with AI</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.modeBtn, creatorMode === 'manual' && styles.modeBtnActive]} onPress={() => setCreatorMode('manual')}><Text style={[styles.modeBtnText, creatorMode === 'manual' && styles.modeBtnTextActive]}>Create your own</Text></TouchableOpacity>
          </View>
          {creatorMode === 'ai' ? (
            <View style={styles.card}>
              <Text style={styles.label}>Subject</Text>
              <TouchableOpacity style={styles.subjectField} onPress={() => setSubjectModalOpen(true)}><Text style={[styles.subjectFieldText, !topic && styles.subjectFieldPlaceholder]} numberOfLines={1}>{topic || 'Select a subject'}</Text><Text style={styles.subjectFieldArrow}>v</Text></TouchableOpacity>
              <Text style={styles.label}>Number of Questions</Text>
              <View style={styles.row}>{['3', '5', '10', '15'].map((value) => <TouchableOpacity key={value} style={[styles.smallPill, numQuestions === value && styles.smallPillActive, styles.flexBtn]} onPress={() => setNumQuestions(value)}><Text style={[styles.smallPillText, numQuestions === value && styles.smallPillTextActive]}>{value}</Text></TouchableOpacity>)}</View>
              <TouchableOpacity style={styles.primaryBtn} onPress={generateQuiz}><Text style={styles.primaryBtnText}>Generate Quiz</Text></TouchableOpacity>
            </View>
          ) : (
            <View>
              <View style={styles.card}>
                <Text style={styles.label}>Quiz Title</Text>
                <TextInput style={styles.input} value={manualTitle} onChangeText={setManualTitle} placeholder="Example: Cell Biology Review" placeholderTextColor="#8f96ad" />
              </View>
              {manualQuestions.map(questionCard)}
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setManualQuestions((currentQuestions) => [...currentQuestions, createManualDraftQuestion()])}><Text style={styles.secondaryBtnText}>Add another question</Text></TouchableOpacity>
              <View style={styles.row}>
                <TouchableOpacity style={[styles.secondaryBtn, styles.flexBtn]} onPress={() => handleSaveManualQuiz(false)}><Text style={styles.secondaryBtnText}>Save to Library</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.primaryBtn, styles.flexBtn]} onPress={() => handleSaveManualQuiz(true)}><Text style={styles.primaryBtnText}>Save and Start</Text></TouchableOpacity>
              </View>
            </View>
          )}
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => setScreen('library')}><Text style={styles.secondaryBtnText}>Quiz Library ({library.length})</Text></TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
      <Modal visible={subjectModalOpen} transparent animationType="fade" onRequestClose={() => setSubjectModalOpen(false)}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior="padding" keyboardVerticalOffset={KEYBOARD_OFFSET}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Choose a subject</Text>
            <TextInput style={styles.input} value={subjectSearch} onChangeText={setSubjectSearch} placeholder="Search subjects..." placeholderTextColor="#8f96ad" />
            <ScrollView style={styles.modalList} contentContainerStyle={{ gap: 8, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
              {filteredSubjects.map((subject) => <TouchableOpacity key={subject} style={styles.subjectOption} onPress={() => { setTopic(subject); setSubjectModalOpen(false); setSubjectSearch(''); }}><Text style={styles.subjectOptionText}>{subject}</Text></TouchableOpacity>)}
              {filteredSubjects.length === 0 ? <Text style={styles.sub}>No subjects found.</Text> : null}
            </ScrollView>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => { setSubjectModalOpen(false); setSubjectSearch(''); }}><Text style={styles.primaryBtnText}>Close</Text></TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      {dialogNode}
    </>
  );

  if (screen === 'generating') return <><View style={styles.centered}><ActivityIndicator color="#e94560" size="large" /><Text style={styles.generatingText}>Generating your quiz...</Text><Text style={styles.sub}>PocketScholar is building questions for {topic}.</Text></View>{dialogNode}</>;

  if (screen === 'taking' && quiz) {
    const question = quiz.questions[current];
    return <><ScrollView style={styles.container} contentContainerStyle={styles.content}><Text style={styles.sub}>{current + 1} / {quiz.questions.length}</Text><View style={styles.progressBar}><View style={[styles.progressFill, { width: `${((current + 1) / quiz.questions.length) * 100}%` }]} /></View><View style={styles.readyBadge}><Text style={styles.readyBadgeText}>{quiz.createdWith === 'manual' ? 'Create your own' : 'Create with AI'}</Text></View><Text style={styles.label}>{quiz.title}</Text><Text style={styles.question}>{question.question}</Text>{question.options.map((option, index) => <TouchableOpacity key={`${option}-${index}`} style={[styles.optionBtn, selected && option === question.answer && styles.optionCorrect, selected && option === selected && option !== question.answer && styles.optionWrong]} onPress={() => !selected && setSelected(option)}><Text style={styles.optionText}>{option}</Text></TouchableOpacity>)}{selected && selected !== question.answer ? <View style={styles.explanationCard}><Text style={styles.explanationTitle}>Why the correct answer is right</Text>{explanationLoading ? <Text style={styles.explanationText}>Preparing a quick explanation...</Text> : <Text style={styles.explanationText}>{answerExplanation || buildFallbackExplanation(question, selected)}</Text>}</View> : null}{selected ? <TouchableOpacity style={styles.primaryBtn} onPress={handleNext}><Text style={styles.primaryBtnText}>{current + 1 >= quiz.questions.length ? 'See Results' : 'Next'}</Text></TouchableOpacity> : null}</ScrollView>{dialogNode}</>;
  }

  if (screen === 'results' && quiz) return <><ScrollView style={styles.container} contentContainerStyle={styles.content}><Text style={styles.resultBadge}>{Math.round((score / quiz.questions.length) * 100) >= 80 ? 'Excellent' : Math.round((score / quiz.questions.length) * 100) >= 50 ? 'Nice Work' : 'Keep Going'}</Text><Text style={styles.resultScore}>{score}/{quiz.questions.length}</Text><Text style={styles.resultPct}>{Math.round((score / quiz.questions.length) * 100)}%</Text><Text style={styles.sub}>{quiz.title}</Text><View style={styles.card}><Text style={styles.cardTitle}>Study next</Text>{recommendations.map((item) => <View key={item.topic} style={styles.recommendationRow}><Text style={styles.recommendationTopic}>{item.topic}</Text><Text style={styles.recommendationReason}>{item.reason}</Text></View>)}</View><View style={styles.row}><TouchableOpacity style={[styles.secondaryBtn, styles.flexBtn]} onPress={() => startQuiz(quiz)}><Text style={styles.secondaryBtnText}>Retake</Text></TouchableOpacity>{library.some((item) => item.id === quiz.id) ? null : <TouchableOpacity style={[styles.primaryBtn, styles.flexBtn]} onPress={() => persistQuiz(quiz)}><Text style={styles.primaryBtnText}>Save Quiz</Text></TouchableOpacity>}</View><TouchableOpacity style={styles.secondaryBtn} onPress={handleExportResults}><Text style={styles.secondaryBtnText}>Export Results</Text></TouchableOpacity><TouchableOpacity style={styles.primaryBtn} onPress={() => setScreen('home')}><Text style={styles.primaryBtnText}>New Quiz</Text></TouchableOpacity></ScrollView>{dialogNode}</>;

  return <><View style={styles.container}><TouchableOpacity style={styles.backBtn} onPress={() => setScreen('home')}><Text style={styles.link}>Back</Text></TouchableOpacity><Text style={[styles.title, { paddingHorizontal: 20 }]}>Quiz Library</Text>{library.length === 0 ? <View style={styles.centered}><Text style={styles.title}>No saved quizzes</Text><Text style={styles.sub}>Create a quiz with AI or write one yourself to see it here.</Text></View> : <FlatList data={library} keyExtractor={(item) => item.id} contentContainerStyle={{ padding: 14 }} renderItem={({ item }) => <View style={styles.card}><View style={styles.row}><Text style={styles.cardTitle}>{item.title}</Text><View style={styles.smallPill}><Text style={styles.smallPillText}>{item.createdWith === 'manual' ? 'Manual' : 'AI'}</Text></View></View><Text style={styles.sub}>{item.questions.length} questions | {item.createdAt}</Text><View style={styles.row}><TouchableOpacity style={styles.secondaryBtn} onPress={() => startQuiz(item)}><Text style={styles.secondaryBtnText}>Start</Text></TouchableOpacity><TouchableOpacity onPress={() => showDialog({ title: 'Delete quiz?', message: 'This cannot be undone.', actions: [{ label: 'Cancel' }, { label: 'Delete', variant: 'danger', onPress: async () => setLibrary(await deleteQuizFromLibrary(item.id)) }] })}><Text style={styles.linkDanger}>Delete</Text></TouchableOpacity></View></View>} />}</View>{dialogNode}</>;
}
