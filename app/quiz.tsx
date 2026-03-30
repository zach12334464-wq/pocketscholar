import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { requestOnlineAi } from '../lib/ai';
import { SUBJECT_CATALOG } from '../lib/subjectPacks';
import { useAppDialog } from '../lib/useAppDialog';
import { QUIZ_AD_REWARD, canGenerateQuizQuestions, consumeQuizCredits, getUsageSnapshot, rewardQuizCredits } from '../lib/usage';

interface Question {
  question: string;
  options: string[];
  answer: string;
}

interface Quiz {
  id: string;
  title: string;
  questions: Question[];
  createdAt: string;
}

type Screen = 'home' | 'generating' | 'taking' | 'results' | 'library';

const SUBJECT_OPTIONS = SUBJECT_CATALOG.map((subject) => subject.label).sort((a, b) => a.localeCompare(b));

const isQuestion = (value: unknown): value is Question => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Question;
  return (
    typeof candidate.question === 'string' &&
    Array.isArray(candidate.options) &&
    candidate.options.length === 4 &&
    candidate.options.every((option) => typeof option === 'string' && option.trim().length > 0) &&
    typeof candidate.answer === 'string' &&
    candidate.options.includes(candidate.answer)
  );
};

const extractQuestions = (raw: string): Question[] => {
  const cleaned = raw.replace(/```json|```/g, '').trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  const payload = match ? match[0] : cleaned;
  const parsed = JSON.parse(payload);
  if (!Array.isArray(parsed)) throw new Error('Quiz response was not a question list.');
  const questions = parsed.filter(isQuestion);
  if (questions.length === 0) throw new Error('Quiz response did not contain valid questions.');
  return questions;
};

export default function QuizScreen() {
  const [screen, setScreen] = useState<Screen>('home');
  const [topic, setTopic] = useState('');
  const [numQuestions, setNumQuestions] = useState('5');
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [subjectSearch, setSubjectSearch] = useState('');
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [score, setScore] = useState(0);
  const [library, setLibrary] = useState<Quiz[]>([]);
  const { showDialog, dialogNode } = useAppDialog();

  const filteredSubjects = SUBJECT_OPTIONS.filter((subject) =>
    subject.toLowerCase().includes(subjectSearch.trim().toLowerCase())
  );

  useEffect(() => {
    loadLibrary();
  }, []);

  const loadLibrary = async () => {
    try {
      const raw = await AsyncStorage.getItem('quiz_library');
      setLibrary(raw ? JSON.parse(raw) : []);
    } catch {}
  };

  const saveToLibrary = async (newQuiz: Quiz) => {
    try {
      const raw = await AsyncStorage.getItem('quiz_library');
      const existing: Quiz[] = raw ? JSON.parse(raw) : [];
      const updated = [newQuiz, ...existing];
      await AsyncStorage.setItem('quiz_library', JSON.stringify(updated));
      setLibrary(updated);
    } catch {}
  };

  const deleteFromLibrary = async (id: string) => {
    showDialog({
      title: 'Delete quiz?',
      message: 'This cannot be undone.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Delete',
          variant: 'danger',
          onPress: async () => {
            const updated = library.filter((item) => item.id !== id);
            setLibrary(updated);
            await AsyncStorage.setItem('quiz_library', JSON.stringify(updated));
          },
        },
      ],
    });
  };

  const refreshUsage = async () => {
    return getUsageSnapshot();
  };

  const handleWatchAdForQuiz = () => {
    showDialog({
      title: 'Watch ad to continue?',
      message: `This placeholder reward gives you +${QUIZ_AD_REWARD} quiz question credits today.`,
      actions: [
        { label: 'Cancel' },
        {
          label: 'Watch Ad',
          variant: 'primary',
          onPress: async () => {
            await rewardQuizCredits(QUIZ_AD_REWARD);
            const snapshot = await refreshUsage();
            showDialog({ title: 'Credits added', message: `${snapshot.quizRemaining} quiz questions are now available.` });
          },
        },
      ],
    });
  };

  const handlePremiumPress = () => {
    showDialog({
      title: 'Premium option added',
      message: 'To continue with higher-quality AI and higher limits, the user will need Premium. Billing is not set up yet, but the upgrade option is now part of the flow.',
    });
  };

  const generateQuiz = async () => {
    if (!topic.trim()) {
      showDialog({ title: 'Missing topic', message: 'Choose or enter a topic before generating a quiz.' });
      return;
    }

    const n = Math.max(1, parseInt(numQuestions, 10) || 5);
    const snapshot = await refreshUsage();
    const allowed = await canGenerateQuizQuestions(n);

    if (!allowed) {
      showDialog({
        title: 'Quiz limit reached',
        message: `You only have ${snapshot.quizRemaining} quiz question${snapshot.quizRemaining === 1 ? '' : 's'} left today. Watch an ad to unlock more questions or upgrade to Premium later.`,
        actions: [
          { label: 'Not now' },
          { label: 'Watch Ad', variant: 'primary', onPress: handleWatchAdForQuiz },
          { label: 'Premium', variant: 'danger', onPress: handlePremiumPress },
        ],
      });
      return;
    }

    setScreen('generating');

    try {
      const raw = await requestOnlineAi(
        [
          {
            role: 'system',
            content:
              'You are a quiz generator. Return ONLY a valid JSON array with no extra text, no markdown, and no backticks. Each item must have: "question" (string), "options" (array of exactly 4 strings), and "answer" (string matching one option exactly).',
          },
          {
            role: 'user',
            content: `Generate ${n} multiple choice questions about "${topic}" for a high school student. Keep the wording clear and the answers factual.`,
          },
        ],
        2048
      );
      if (!raw.ok) {
        throw new Error(raw.reason);
      }

      const questions = extractQuestions(raw.text);
      await consumeQuizCredits(questions.length);
      await refreshUsage();

      const newQuiz: Quiz = {
        id: Date.now().toString(),
        title: topic.trim(),
        questions,
        createdAt: new Date().toLocaleDateString(),
      };

      setQuiz(newQuiz);
      setCurrent(0);
      setAnswers([]);
      setScore(0);
      setSelected(null);
      setScreen('taking');
    } catch (error) {
      const isOfflineError = error instanceof Error && error.message === 'offline';
      showDialog({
        title: 'Quiz unavailable',
        message: isOfflineError
          ? 'You are offline right now. Quiz generation needs online AI, so reconnect to generate more questions.'
          : 'PocketScholar could not generate that quiz right now. Please try again in a moment.',
      });
      setScreen('home');
    }
  };

  const handleAnswer = (option: string) => {
    if (!selected) setSelected(option);
  };

  const handleNext = () => {
    if (!selected || !quiz) return;
    const correct = quiz.questions[current].answer;
    const newAnswers = [...answers, selected];
    const newScore = selected === correct ? score + 1 : score;

    if (current + 1 >= quiz.questions.length) {
      setAnswers(newAnswers);
      setScore(newScore);
      setScreen('results');
      return;
    }

    setAnswers(newAnswers);
    setScore(newScore);
    setCurrent(current + 1);
    setSelected(null);
  };

  const handleSave = () => {
    if (!quiz) return;
    saveToLibrary(quiz);
    showDialog({ title: 'Saved', message: 'Quiz added to your library.' });
  };

  const retakeQuiz = (savedQuiz: Quiz) => {
    setQuiz(savedQuiz);
    setCurrent(0);
    setAnswers([]);
    setScore(0);
    setSelected(null);
    setScreen('taking');
  };

  if (screen === 'home') {
    return (
      <>
        <ScrollView style={styles.container} contentContainerStyle={{ padding: 20 }}>
          <Text style={styles.title}>Quiz Generator</Text>
          <Text style={styles.sub}>Pick a subject from the list below, then generate a quiz instantly.</Text>

          <Text style={styles.label}>Subject</Text>
          <TouchableOpacity style={styles.subjectField} onPress={() => setSubjectModalOpen(true)}>
            <Text style={[styles.subjectFieldText, !topic && styles.subjectFieldPlaceholder]} numberOfLines={1}>
              {topic || 'Select a subject'}
            </Text>
            <Text style={styles.subjectFieldArrow}>v</Text>
          </TouchableOpacity>

          <Text style={styles.label}>Number of Questions</Text>
          <View style={styles.numRow}>
            {['3', '5', '10', '15'].map((value) => (
              <TouchableOpacity key={value} style={[styles.numBtn, numQuestions === value && styles.numBtnActive]} onPress={() => setNumQuestions(value)}>
                <Text style={[styles.numBtnText, numQuestions === value && styles.numBtnTextActive]}>{value}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={styles.generateBtn} onPress={generateQuiz}>
            <Text style={styles.generateBtnText}>Generate Quiz</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.libraryBtn} onPress={() => { loadLibrary(); setScreen('library'); }}>
            <Text style={styles.libraryBtnText}>Quiz Library ({library.length})</Text>
          </TouchableOpacity>
        </ScrollView>
        <Modal visible={subjectModalOpen} transparent animationType="fade" onRequestClose={() => setSubjectModalOpen(false)}>
          <View style={styles.subjectModalOverlay}>
            <View style={styles.subjectModalCard}>
              <Text style={styles.subjectModalTitle}>Choose a subject</Text>
              <TextInput
                style={styles.subjectSearchInput}
                value={subjectSearch}
                onChangeText={setSubjectSearch}
                placeholder="Search subjects..."
                placeholderTextColor="#8f96ad"
                autoCorrect={false}
              />
              <ScrollView style={styles.subjectList} contentContainerStyle={styles.subjectListContent} keyboardShouldPersistTaps="handled">
                {filteredSubjects.map((subject) => (
                  <TouchableOpacity
                    key={subject}
                    style={styles.subjectOption}
                    onPress={() => {
                      setTopic(subject);
                      setSubjectModalOpen(false);
                      setSubjectSearch('');
                    }}
                  >
                    <Text style={styles.subjectOptionText}>{subject}</Text>
                  </TouchableOpacity>
                ))}
                {filteredSubjects.length === 0 ? <Text style={styles.subjectEmpty}>No subjects found.</Text> : null}
              </ScrollView>
              <TouchableOpacity
                style={styles.subjectModalClose}
                onPress={() => {
                  setSubjectModalOpen(false);
                  setSubjectSearch('');
                }}
              >
                <Text style={styles.subjectModalCloseText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
        {dialogNode}
      </>
    );
  }

  if (screen === 'generating') {
    return (
      <>
        <View style={styles.centered}>
          <ActivityIndicator color="#e94560" size="large" />
          <Text style={styles.generatingText}>Generating your quiz...</Text>
          <Text style={styles.generatingSub}>PocketScholar is building questions for {topic}.</Text>
        </View>
        {dialogNode}
      </>
    );
  }

  if (screen === 'taking' && quiz) {
    const question = quiz.questions[current];
    return (
      <>
        <ScrollView style={styles.container} contentContainerStyle={{ padding: 20 }}>
          <View style={styles.progressRow}>
            <Text style={styles.progressText}>{current + 1} / {quiz.questions.length}</Text>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, { width: `${((current + 1) / quiz.questions.length) * 100}%` }]} />
            </View>
          </View>

          <Text style={styles.questionTitle}>{quiz.title}</Text>
          <Text style={styles.question}>{question.question}</Text>

          {question.options.map((option, index) => (
            <TouchableOpacity
              key={`${option}-${index}`}
              style={[
                styles.optionBtn,
                selected && option === question.answer ? styles.optionCorrect : null,
                selected && option === selected && option !== question.answer ? styles.optionWrong : null,
              ]}
              onPress={() => handleAnswer(option)}
            >
              <Text style={styles.optionText}>{option}</Text>
            </TouchableOpacity>
          ))}

          {selected ? (
            <TouchableOpacity style={styles.nextBtn} onPress={handleNext}>
              <Text style={styles.nextBtnText}>{current + 1 >= quiz.questions.length ? 'See Results' : 'Next'}</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
        {dialogNode}
      </>
    );
  }

  if (screen === 'results' && quiz) {
    const pct = Math.round((score / quiz.questions.length) * 100);
    const badge = pct >= 80 ? 'Excellent' : pct >= 50 ? 'Nice Work' : 'Keep Going';

    return (
      <>
        <ScrollView style={styles.container} contentContainerStyle={{ padding: 20, alignItems: 'center' }}>
          <Text style={styles.resultBadge}>{badge}</Text>
          <Text style={styles.resultScore}>{score}/{quiz.questions.length}</Text>
          <Text style={styles.resultPct}>{pct}%</Text>
          <Text style={styles.resultTitle}>{quiz.title}</Text>

          <View style={styles.resultBtns}>
            <TouchableOpacity style={styles.retakeBtn} onPress={() => retakeQuiz(quiz)}>
              <Text style={styles.retakeBtnText}>Retake</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
              <Text style={styles.saveBtnText}>Save Quiz</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.homeBtn} onPress={() => { setTopic(''); setScreen('home'); }}>
            <Text style={styles.homeBtnText}>New Quiz</Text>
          </TouchableOpacity>
        </ScrollView>
        {dialogNode}
      </>
    );
  }

  if (screen === 'library') {
    return (
      <>
        <View style={styles.container}>
          <TouchableOpacity style={styles.backBtn} onPress={() => setScreen('home')}>
            <Text style={styles.backBtnText}>Back</Text>
          </TouchableOpacity>
          <Text style={[styles.title, { paddingHorizontal: 20 }]}>Quiz Library</Text>

          {library.length === 0 ? (
            <View style={styles.centered}>
              <Text style={styles.emptyIcon}>QUIZ</Text>
              <Text style={styles.emptyTitle}>No saved quizzes</Text>
              <Text style={styles.emptySub}>Generate a quiz and save it to see it here.</Text>
            </View>
          ) : (
            <FlatList
              data={library}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ padding: 14 }}
              renderItem={({ item }) => (
                <View style={styles.libCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.libTitle}>{item.title}</Text>
                    <Text style={styles.libSub}>{item.questions.length} questions | {item.createdAt}</Text>
                  </View>
                  <TouchableOpacity style={styles.retakeBtn} onPress={() => retakeQuiz(item)}>
                    <Text style={styles.retakeBtnText}>Start</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => deleteFromLibrary(item.id)}>
                    <Text style={styles.deleteBtn}>X</Text>
                  </TouchableOpacity>
                </View>
              )}
            />
          )}
        </View>
        {dialogNode}
      </>
    );
  }

  return <>{dialogNode}</>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  centered: { flex: 1, backgroundColor: '#0d0d1a', alignItems: 'center', justifyContent: 'center', padding: 30 },
  title: { color: '#ffffff', fontSize: 22, fontWeight: '800', marginBottom: 6 },
  sub: { color: '#a0a0b0', fontSize: 14, marginBottom: 20, lineHeight: 21 },
  label: { color: '#a0a0b0', fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 },
  subjectField: { backgroundColor: '#16213e', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, borderWidth: 1, borderColor: '#1e1e3a', marginBottom: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  subjectFieldText: { color: '#ffffff', fontSize: 15, flex: 1 },
  subjectFieldPlaceholder: { color: '#a0a0b0' },
  subjectFieldArrow: { color: '#a0a0b0', fontSize: 14, fontWeight: '700' },
  numRow: { flexDirection: 'row', gap: 10, marginBottom: 28 },
  numBtn: { flex: 1, backgroundColor: '#16213e', borderRadius: 10, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: '#1e1e3a' },
  numBtnActive: { backgroundColor: '#e94560', borderColor: '#e94560' },
  numBtnText: { color: '#a0a0b0', fontSize: 15, fontWeight: '700' },
  numBtnTextActive: { color: '#ffffff' },
  generateBtn: { backgroundColor: '#e94560', borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginBottom: 12 },
  generateBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  libraryBtn: { backgroundColor: '#16213e', borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: '#1e1e3a' },
  libraryBtnText: { color: '#a0a0b0', fontSize: 14, fontWeight: '600' },
  generatingText: { color: '#ffffff', fontSize: 18, fontWeight: '700', marginTop: 20 },
  generatingSub: { color: '#a0a0b0', fontSize: 14, marginTop: 8 },
  progressRow: { marginBottom: 20 },
  progressText: { color: '#a0a0b0', fontSize: 12, marginBottom: 8, textAlign: 'right' },
  progressBar: { height: 4, backgroundColor: '#1e1e3a', borderRadius: 2 },
  progressFill: { height: 4, backgroundColor: '#e94560', borderRadius: 2 },
  questionTitle: { color: '#e94560', fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 10 },
  question: { color: '#ffffff', fontSize: 18, fontWeight: '700', lineHeight: 26, marginBottom: 24 },
  optionBtn: { backgroundColor: '#16213e', borderRadius: 12, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: '#1e1e3a' },
  optionCorrect: { backgroundColor: '#1a3a2a', borderColor: '#2ecc71' },
  optionWrong: { backgroundColor: '#3a1a1a', borderColor: '#e94560' },
  optionText: { color: '#ffffff', fontSize: 15 },
  nextBtn: { backgroundColor: '#e94560', borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginTop: 10 },
  nextBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  resultBadge: { color: '#e94560', fontSize: 14, fontWeight: '800', letterSpacing: 1, marginBottom: 12, marginTop: 20, textTransform: 'uppercase' },
  resultScore: { color: '#ffffff', fontSize: 48, fontWeight: '800' },
  resultPct: { color: '#e94560', fontSize: 22, fontWeight: '700', marginBottom: 8 },
  resultTitle: { color: '#a0a0b0', fontSize: 16, marginBottom: 28 },
  resultBtns: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  retakeBtn: { backgroundColor: '#16213e', borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10, borderWidth: 1, borderColor: '#1e1e3a' },
  retakeBtnText: { color: '#ffffff', fontWeight: '700' },
  saveBtn: { backgroundColor: '#e94560', borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  saveBtnText: { color: '#ffffff', fontWeight: '700' },
  homeBtn: { backgroundColor: '#533483', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 40, marginBottom: 30 },
  homeBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  backBtn: { padding: 20, paddingBottom: 8 },
  backBtnText: { color: '#e94560', fontSize: 15, fontWeight: '700' },
  libCard: { backgroundColor: '#16213e', borderRadius: 12, padding: 16, marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#1e1e3a' },
  libTitle: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  libSub: { color: '#a0a0b0', fontSize: 12, marginTop: 4 },
  deleteBtn: { color: '#e94560', fontSize: 16, paddingLeft: 8, fontWeight: '700' },
  emptyIcon: { fontSize: 22, marginBottom: 16, color: '#e94560', fontWeight: '800', letterSpacing: 2 },
  emptyTitle: { color: '#ffffff', fontSize: 18, fontWeight: '700', marginBottom: 8 },
  emptySub: { color: '#a0a0b0', fontSize: 14, textAlign: 'center' },
  subjectModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.64)', justifyContent: 'center', padding: 20 },
  subjectModalCard: { backgroundColor: '#0f1527', borderRadius: 20, borderWidth: 1, borderColor: '#1e1e3a', padding: 18, maxHeight: '80%' },
  subjectModalTitle: { color: '#ffffff', fontSize: 20, fontWeight: '800', marginBottom: 14 },
  subjectSearchInput: { backgroundColor: '#11162a', borderRadius: 12, borderWidth: 1, borderColor: '#1e1e3a', color: '#ffffff', fontSize: 15, paddingHorizontal: 14, paddingVertical: 12 },
  subjectList: { marginTop: 14, flexGrow: 0 },
  subjectListContent: { gap: 8, paddingBottom: 8 },
  subjectOption: { backgroundColor: '#16213e', borderRadius: 12, borderWidth: 1, borderColor: '#1e1e3a', paddingHorizontal: 14, paddingVertical: 13 },
  subjectOptionText: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
  subjectEmpty: { color: '#a0a0b0', fontSize: 14, textAlign: 'center', paddingVertical: 18 },
  subjectModalClose: { backgroundColor: '#e94560', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 14 },
  subjectModalCloseText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
});
