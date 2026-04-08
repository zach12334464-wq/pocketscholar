import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { documentDirectory, writeAsStringAsync } from 'expo-file-system/legacy';
import type { StoredChatFeature, StoredChatMessage } from './chatHistory';
import type { QuizRecommendation } from './quizRecommendations';

function sanitizeFileName(value: string) {
  return value.replace(/[^a-z0-9-_]+/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'pocketscholar-export';
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function shareUri(uri: string, mimeType: string) {
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: 'Share PocketScholar export' });
}

async function writeTextExport(baseName: string, text: string) {
  const uri = `${documentDirectory}${sanitizeFileName(baseName)}.txt`;
  await writeAsStringAsync(uri, text, { encoding: 'utf8' as never });
  await shareUri(uri, 'text/plain');
}

async function writePdfExport(html: string) {
  const result = await Print.printToFileAsync({ html });
  await shareUri(result.uri, 'application/pdf');
}

function renderLines(lines: string[]) {
  return lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('');
}

function formatMessageRole(feature: StoredChatFeature, role: StoredChatMessage['role']) {
  if (role === 'user') return 'You';
  if (role === 'system') return feature === 'notebook' ? 'Notebook note' : 'PocketScholar note';
  return feature === 'notebook' ? 'Notebook AI' : 'PocketScholar';
}

export async function exportChatHistoryAsText(input: {
  feature: StoredChatFeature;
  threadTitle: string;
  messages: StoredChatMessage[];
  noteTitles?: string[];
}) {
  const lines = [
    `PocketScholar ${input.feature === 'notebook' ? 'Notebook' : 'Ask'} Export`,
    `Thread: ${input.threadTitle}`,
    `Exported: ${new Date().toLocaleString()}`,
    input.noteTitles && input.noteTitles.length > 0 ? `Notes: ${input.noteTitles.join(', ')}` : '',
    '',
    ...input.messages.flatMap((message) => [
      `[${new Date(message.createdAt).toLocaleString()}] ${formatMessageRole(input.feature, message.role)}`,
      message.text,
      message.sources?.length ? `Sources: ${message.sources.join(', ')}` : '',
      '',
    ]),
  ].filter(Boolean);

  await writeTextExport(`${input.feature}-${input.threadTitle}`, lines.join('\n'));
}

export async function exportChatHistoryAsPdf(input: {
  feature: StoredChatFeature;
  threadTitle: string;
  messages: StoredChatMessage[];
  noteTitles?: string[];
}) {
  const html = `
    <html>
      <body style="font-family: Helvetica, Arial, sans-serif; padding: 24px; color: #0f172a;">
        <h1>PocketScholar ${input.feature === 'notebook' ? 'Notebook' : 'Ask'} Export</h1>
        <p><strong>Thread:</strong> ${escapeHtml(input.threadTitle)}</p>
        <p><strong>Exported:</strong> ${escapeHtml(new Date().toLocaleString())}</p>
        ${input.noteTitles?.length ? `<p><strong>Notes:</strong> ${escapeHtml(input.noteTitles.join(', '))}</p>` : ''}
        ${input.messages
          .map(
            (message) => `
              <div style="margin: 18px 0; padding: 14px; border: 1px solid #dbe4ff; border-radius: 12px;">
                <h3 style="margin: 0 0 8px 0;">${escapeHtml(formatMessageRole(input.feature, message.role))}</h3>
                <p style="font-size: 12px; color: #475569;">${escapeHtml(new Date(message.createdAt).toLocaleString())}</p>
                ${renderLines(message.text.split('\n').filter(Boolean))}
                ${message.sources?.length ? `<p><strong>Sources:</strong> ${escapeHtml(message.sources.join(', '))}</p>` : ''}
              </div>
            `
          )
          .join('')}
      </body>
    </html>
  `;

  await writePdfExport(html);
}

export async function exportQuizResultsAsText(input: {
  title: string;
  createdWith: string;
  score: number;
  total: number;
  questions: Array<{ question: string; options: string[]; answer: string }>;
  answers: string[];
  recommendations: QuizRecommendation[];
}) {
  const lines = [
    'PocketScholar Quiz Results',
    `Quiz: ${input.title}`,
    `Mode: ${input.createdWith}`,
    `Score: ${input.score}/${input.total}`,
    `Exported: ${new Date().toLocaleString()}`,
    '',
    'Recommended next topics:',
    ...input.recommendations.map((item) => `- ${item.topic}: ${item.reason}`),
    '',
    ...input.questions.flatMap((question, index) => [
      `Q${index + 1}: ${question.question}`,
      `Your answer: ${input.answers[index] || 'No answer'}`,
      `Correct answer: ${question.answer}`,
      '',
    ]),
  ];

  await writeTextExport(`quiz-results-${input.title}`, lines.join('\n'));
}

export async function exportQuizResultsAsPdf(input: {
  title: string;
  createdWith: string;
  score: number;
  total: number;
  questions: Array<{ question: string; options: string[]; answer: string }>;
  answers: string[];
  recommendations: QuizRecommendation[];
}) {
  const html = `
    <html>
      <body style="font-family: Helvetica, Arial, sans-serif; padding: 24px; color: #0f172a;">
        <h1>PocketScholar Quiz Results</h1>
        <p><strong>Quiz:</strong> ${escapeHtml(input.title)}</p>
        <p><strong>Mode:</strong> ${escapeHtml(input.createdWith)}</p>
        <p><strong>Score:</strong> ${input.score}/${input.total}</p>
        <h2>Recommended next topics</h2>
        <ul>
          ${input.recommendations.map((item) => `<li><strong>${escapeHtml(item.topic)}:</strong> ${escapeHtml(item.reason)}</li>`).join('')}
        </ul>
        <h2>Question review</h2>
        ${input.questions
          .map(
            (question, index) => `
              <div style="margin: 18px 0; padding: 14px; border: 1px solid #dbe4ff; border-radius: 12px;">
                <h3 style="margin: 0 0 8px 0;">Q${index + 1}. ${escapeHtml(question.question)}</h3>
                <p><strong>Your answer:</strong> ${escapeHtml(input.answers[index] || 'No answer')}</p>
                <p><strong>Correct answer:</strong> ${escapeHtml(question.answer)}</p>
              </div>
            `
          )
          .join('')}
      </body>
    </html>
  `;

  await writePdfExport(html);
}
