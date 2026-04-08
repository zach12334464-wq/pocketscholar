import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { readAsStringAsync } from 'expo-file-system/legacy';
import { unzipSync } from 'fflate';
import { Platform } from 'react-native';
import type { StoredChatMessage } from './chatHistory';
import { normalizeUserInput } from './inputAssist';
type QuestionType =
  | 'definition'
  | 'summary'
  | 'list'
  | 'keyFacts'
  | 'revision'
  | 'howTo'
  | 'formula'
  | 'comparison'
  | 'relationship'
  | 'general';

export interface NotebookDocument {
  id: string;
  name: string;
  uri: string;
  type: string;
  size?: number;
  text: string;
  preview: string;
  addedAt: string;
  textLength: number;
  extractionStatus: 'good' | 'limited' | 'poor';
  extractionMethod: 'plain_text' | 'ocr' | 'docx' | 'pdf_text' | 'pdf_binary' | 'legacy_word' | 'binary_fallback';
  qualityWarnings: string[];
}

export interface NotebookChunkMatch {
  documentId: string;
  documentName: string;
  chunk: string;
  score: number;
}

export interface NotebookAnswer {
  answer: string;
  matches: NotebookChunkMatch[];
  limited: boolean;
  status: 'blocked' | 'grounded' | 'limited';
  sources: string[];
}

export interface NotebookContextResult {
  matches: NotebookChunkMatch[];
  contextText: string;
  hasContent: boolean;
  primaryDocument: string;
}

type NotebookDocumentStore = {
  globalDocuments: NotebookDocument[];
  threadDocuments: Record<string, NotebookDocument[]>;
};

const NOTEBOOK_STORAGE_KEY = 'notebook_documents_v1';
const MAX_DOCUMENT_CHARS = 180000;
const MAX_CHUNK_LENGTH = 500;
const MIN_DOCUMENT_CHARS = 20;
const MAX_HISTORY_MESSAGES = 10;
const MAX_MATCHES = 10;
const MAX_SUMMARY_SENTENCES = 5;
const NOTEBOOK_FOLLOW_UP_PATTERNS = [
  /\b(it|that|this|those|these|they|them)\b/i,
  /\b(more|continue|go on|what about|what else|explain that|break that down)\b/i,
  /\b(compare it|compare that|expand on that|summarize that|what does that mean)\b/i,
];

const TEXT_FILE_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'jsonl',
  'ndjson',
  'xml',
  'html',
  'htm',
  'yaml',
  'yml',
  'toml',
  'ini',
  'conf',
  'cfg',
  'tex',
  'rst',
  'srt',
  'ass',
  'vtt',
  'rtf',
  'log',
  'sql',
  'js',
  'jsx',
  'ts',
  'tsx',
  'py',
  'java',
  'kt',
  'c',
  'cc',
  'cpp',
  'h',
  'hpp',
  'cs',
  'php',
  'rb',
  'go',
  'rs',
  'swift',
  'sh',
  'bat',
  'ps1',
]);

const IMAGE_FILE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'heic', 'heif', 'webp', 'bmp']);

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getExtension(name: string) {
  const ext = name.split('.').pop()?.toLowerCase();
  return ext ?? '';
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }

  return 'Unknown upload error.';
}

function decodeHtmlEntities(input: string) {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#160;/g, ' ')
    .replace(/&#8211;/g, '-')
    .replace(/&#8212;/g, '-')
    .replace(/&#8216;|&#8217;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&#(\d+);/g, (_match, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCharCode(parseInt(code, 16)));
}

function normalizeWhitespace(text: string) {
  return text
    .replace(/\u0000/g, ' ')
    .replace(/\r/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/\f/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanExtractedText(text: string) {
  return normalizeWhitespace(
    text
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, ' ')
      .replace(/\\t/g, ' ')
      .replace(/\s+/g, ' ')
  );
}

function isLikelyCorruptedLine(line: string) {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (trimmed.length < 2) return true;

  const letters = (trimmed.match(/[A-Za-z]/g) ?? []).length;
  const digits = (trimmed.match(/[0-9]/g) ?? []).length;
  const symbols = (trimmed.match(/[^A-Za-z0-9\s.,;:!?'"()\-/]/g) ?? []).length;
  const compactLength = trimmed.replace(/\s+/g, '').length || 1;
  const noiseRatio = (symbols + Math.max(0, digits - letters)) / compactLength;

  if (letters === 0 && digits > 3) return true;
  if (noiseRatio > 0.55 && letters < 4) return true;
  if (/^[A-Za-z0-9+/=]{20,}$/.test(trimmed)) return true;

  return false;
}

function sanitizeExtractedText(text: string, options: { aggressive?: boolean } = {}) {
  const cleaned = cleanExtractedText(text);
  const lines = cleaned
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const filtered = lines.filter((line) => {
    if (!options.aggressive) {
      return !/^[0-9\s.+\-/%()<>[\]\\]+$/.test(line) || /[A-Za-z]{2,}/.test(line);
    }

    return !isLikelyCorruptedLine(line);
  });

  const deduped = filtered.filter((line, index) => filtered.indexOf(line) === index);
  return cleanExtractedText(deduped.join('\n'));
}

function splitIntoSentences(text: string) {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

function trimNotebookHistory(messages: StoredChatMessage[]) {
  return messages.filter((message) => message.role !== 'system').slice(-MAX_HISTORY_MESSAGES);
}

function getLastMessageByRole(messages: StoredChatMessage[], role: StoredChatMessage['role']) {
  return [...messages].reverse().find((message) => message.role === role) ?? null;
}

function isFollowUpQuestion(query: string) {
  const compact = query.trim();
  return compact.length <= 80 && NOTEBOOK_FOLLOW_UP_PATTERNS.some((pattern) => pattern.test(compact));
}

function getLastUserQuestion(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'user')?.text.trim() ?? '';
}

function resolveNotebookQuery(query: string, messages: StoredChatMessage[]) {
  if (!isFollowUpQuestion(query)) {
    return query;
  }

  const lastUserQuestion = getLastUserQuestion(messages);
  const lastAiAnswer = getLastMessageByRole(messages, 'ai')?.text.trim() ?? '';

  if (!lastUserQuestion || lastUserQuestion.toLowerCase() === query.toLowerCase()) {
    return query;
  }

  return [lastUserQuestion, lastAiAnswer.slice(0, 240), query].filter(Boolean).join('\n');
}

function base64ToUint8Array(base64: string) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i += 1) {
    lookup[chars.charCodeAt(i)] = i;
  }

  const sanitized = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const padding = sanitized.endsWith('==') ? 2 : sanitized.endsWith('=') ? 1 : 0;
  const byteLength = Math.floor((sanitized.length * 3) / 4) - padding;
  const bytes = new Uint8Array(byteLength);

  let byteIndex = 0;
  for (let i = 0; i < sanitized.length; i += 4) {
    const encoded1 = lookup[sanitized.charCodeAt(i)];
    const encoded2 = lookup[sanitized.charCodeAt(i + 1)];
    const encoded3 = sanitized[i + 2] === '=' ? 0 : lookup[sanitized.charCodeAt(i + 2)];
    const encoded4 = sanitized[i + 3] === '=' ? 0 : lookup[sanitized.charCodeAt(i + 3)];

    bytes[byteIndex] = (encoded1 << 2) | (encoded2 >> 4);
    byteIndex += 1;

    if (sanitized[i + 2] !== '=' && byteIndex < byteLength) {
      bytes[byteIndex] = ((encoded2 & 15) << 4) | (encoded3 >> 2);
      byteIndex += 1;
    }

    if (sanitized[i + 3] !== '=' && byteIndex < byteLength) {
      bytes[byteIndex] = ((encoded3 & 3) << 6) | encoded4;
      byteIndex += 1;
    }
  }

  return bytes;
}

function utf8BytesToString(bytes: Uint8Array) {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(bytes);
  }

  let result = '';
  for (let index = 0; index < bytes.length; index += 1) {
    result += String.fromCharCode(bytes[index]);
  }

  try {
    return decodeURIComponent(escape(result));
  } catch {
    return result;
  }
}

function binaryBytesToString(bytes: Uint8Array) {
  let result = '';
  for (let index = 0; index < bytes.length; index += 1) {
    result += String.fromCharCode(bytes[index]);
  }
  return result;
}

function looksLikePdfCommand(line: string) {
  return /\b(BT|ET|Tf|Tm|Td|TD|Tj|TJ|cm|re|rg|RG|q|Q|Do|w|m|l|c|v|y|h|S|f|F)\b/.test(line);
}

function isCorruptedPdfLine(line: string) {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (trimmed.length < 3) return true;
  if (looksLikePdfCommand(trimmed)) return true;
  if (/^[0-9\s.+\-/%()<>[\]\\]+$/.test(trimmed) && !/[A-Za-z]{2,}/.test(trimmed)) return true;

  const symbolCount = (trimmed.match(/[^A-Za-z0-9\s.,;:!?'"()\-/]/g) ?? []).length;
  const digitCount = (trimmed.match(/[0-9]/g) ?? []).length;
  const letterCount = (trimmed.match(/[A-Za-z]/g) ?? []).length;
  const noiseRatio = trimmed.length > 0 ? (symbolCount + Math.max(0, digitCount - letterCount)) / trimmed.length : 1;

  if (noiseRatio > 0.45 && letterCount < digitCount) return true;
  if (!/[A-Za-z]{3,}/.test(trimmed) && digitCount > 6) return true;

  return false;
}

function sanitizePdfExtractedText(text: string) {
  const lines = text
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const filtered = lines.filter((line) => !isCorruptedPdfLine(line));
  const deduped = filtered.filter((line, index) => filtered.indexOf(line) === index);

  return sanitizeExtractedText(deduped.join('\n'), { aggressive: true });
}

function extractPrintableRuns(binary: string) {
  return (
    binary.match(/[A-Za-z][A-Za-z0-9 ,.;:'"!?()[\]\/\\@#%&*_+\-=]{5,}/g) ?? []
  ).join('\n');
}

function extractTextFromDocx(bytes: Uint8Array) {
  const archive = unzipSync(bytes);
  const xmlTargets = Object.keys(archive)
    .filter((name) => /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(name))
    .sort();

  const xmlText = xmlTargets
    .map((name) => utf8BytesToString(archive[name]))
    .join('\n');

  if (!xmlText.trim()) {
    return '';
  }

  return sanitizeExtractedText(
    decodeHtmlEntities(
      xmlText
        .replace(/<\/w:p>/g, '\n\n')
        .replace(/<\/w:tr>/g, '\n')
        .replace(/<w:tab\/>/g, ' ')
        .replace(/<w:br[^>]*\/>/g, '\n')
        .replace(/<[^>]+>/g, ' ')
    )
  );
}

function decodePdfLiteral(input: string) {
  return input
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\([0-7]{3})/g, (_match, octal) => String.fromCharCode(parseInt(octal, 8)))
    .replace(/\\\\/g, '\\');
}

function extractTextFromPdf(bytes: Uint8Array) {
  const binary = binaryBytesToString(bytes);
  const literalChunks = [...binary.matchAll(/\(([^()]*(?:\\.[^()]*)*)\)\s*(?:Tj|'|")/g)]
    .map((match) => decodePdfLiteral(match[1]));
  const arrayChunks = [...binary.matchAll(/\[(.*?)\]\s*TJ/g)].flatMap((match) =>
    [...match[1].matchAll(/\(([^()]*(?:\\.[^()]*)*)\)/g)].map((item) => decodePdfLiteral(item[1]))
  );
  const hexChunks = [...binary.matchAll(/<([0-9A-Fa-f]{4,})>\s*(?:Tj|'|")/g)].map((match) => {
    const hex = match[1];
    let result = '';
    for (let index = 0; index < hex.length; index += 2) {
      const code = parseInt(hex.slice(index, index + 2), 16);
      if (!Number.isNaN(code) && code > 31) {
        result += String.fromCharCode(code);
      }
    }
    return result;
  });
  const hexArrayChunks = [...binary.matchAll(/\[(.*?)\]\s*TJ/g)].flatMap((match) =>
    [...match[1].matchAll(/<([0-9A-Fa-f]{4,})>/g)].map((item) => {
      const hex = item[1];
      let result = '';
      for (let index = 0; index < hex.length; index += 2) {
        const code = parseInt(hex.slice(index, index + 2), 16);
        if (!Number.isNaN(code) && code > 31) {
          result += String.fromCharCode(code);
        }
      }
      return result;
    })
  );

  const extracted = sanitizePdfExtractedText([...literalChunks, ...arrayChunks, ...hexChunks, ...hexArrayChunks].join('\n'));
  if (extracted.length >= 120) {
    return extracted;
  }

  return sanitizePdfExtractedText(extractPrintableRuns(binary));
}

function extractTextFromLegacyWord(bytes: Uint8Array) {
  return sanitizeExtractedText(extractPrintableRuns(binaryBytesToString(bytes)), { aggressive: true });
}

async function extractTextFromImageOcr(uri: string) {
  if (Platform.OS === 'web') {
    throw new Error('Image text recognition is not available on web yet. Please upload a text, PDF, or Word document instead.');
  }

  let getTextFromFrame: ((uri: string) => Promise<string[]>) | undefined;

  try {
    ({ getTextFromFrame } = await import('expo-text-recognition'));
  } catch {
    throw new Error(
      'Image text recognition is not available in this build yet. Use a development or production build, or upload a text, PDF, or Word document instead.'
    );
  }

  const lines = await getTextFromFrame(uri);
  return sanitizeExtractedText(lines.join('\n'), { aggressive: true });
}

async function readUtf8File(uri: string) {
  try {
    return await new File(uri).text();
  } catch {
    return readAsStringAsync(uri, { encoding: 'utf8' });
  }
}

async function readBase64File(uri: string) {
  try {
    return await new File(uri).base64();
  } catch {
    return readAsStringAsync(uri, { encoding: 'base64' });
  }
}

function buildPreview(text: string) {
  return text.slice(0, 220).trim();
}

function countWords(text: string) {
  return text.split(/\s+/).filter(Boolean).length;
}

function countUniqueWords(text: string) {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/i)
      .map((part) => part.trim())
      .filter((part) => part.length > 2)
  ).size;
}

function assessExtractionQuality(
  text: string,
  method: NotebookDocument['extractionMethod'],
  name: string
): Pick<NotebookDocument, 'extractionStatus' | 'qualityWarnings'> {
  const warnings: string[] = [];
  const length = text.length;
  const words = countWords(text);
  const uniqueWords = countUniqueWords(text);
  const printableRatio = text.length > 0 ? (text.match(/[A-Za-z0-9\s.,;:!?()[\]'"-]/g)?.length ?? 0) / text.length : 0;
  const lineCount = text.split('\n').filter(Boolean).length;

  if (length < 120 || words < 25) {
    warnings.push('Very little readable text was extracted from this file.');
  }
  if (uniqueWords < 20) {
    warnings.push('The extracted text has very low vocabulary variety, which can happen with weak PDF extraction.');
  }
  if (printableRatio < 0.85) {
    warnings.push('Some extracted characters look noisy or corrupted.');
  }
  if (method === 'pdf_binary') {
    warnings.push('This PDF needed a binary fallback extractor, so answers may be less reliable.');
  }
  if (lineCount <= 2 && length > 0) {
    warnings.push('The extracted text has very little structure.');
  }
  if (/scan|image/i.test(name) && method !== 'ocr') {
    warnings.push('This file may be image-based, so text extraction could be incomplete.');
  }

  const extractionStatus: NotebookDocument['extractionStatus'] =
    warnings.length >= 3 ? 'poor' : warnings.length >= 1 ? 'limited' : 'good';

  return { extractionStatus, qualityWarnings: warnings };
}

function chunkText(text: string) {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

  const chunks: string[] = [];

  for (const paragraph of paragraphs) {
    if (paragraph.length <= MAX_CHUNK_LENGTH) {
      chunks.push(paragraph);
      continue;
    }

    const sentences = paragraph
      .split(/(?<=[.!?])\s+/)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length > 0);

    let current = '';
    for (const sentence of sentences) {
      const candidate = current ? `${current} ${sentence}` : sentence;
      if (candidate.length > MAX_CHUNK_LENGTH && current) {
        chunks.push(current);
        current = sentence;
      } else {
        current = candidate;
      }
    }

    if (current) {
      chunks.push(current);
    }
  }

  return chunks.length > 0 ? chunks : [text.slice(0, MAX_CHUNK_LENGTH)];
}

function isHeadingLine(line: string) {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (trimmed.length > 90) return false;
  return (
    /^[A-Z][A-Z\s0-9:,-]{4,}$/.test(trimmed) ||
    /^(chapter|section|unit|topic|overview|summary|introduction|abstract|conclusion)\b/i.test(trimmed)
  );
}

function splitKeywords(query: string) {
  return query
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((part) => part.trim())
    .filter((part) => part.length > 2);
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function getQuestionTerms(query: string) {
  return uniqueStrings(
    query
      .toLowerCase()
      .split(/[^a-z0-9]+/i)
      .map((part) => part.trim())
      .filter((part) => part.length > 2)
  );
}

function inferQuestionType(question: string): QuestionType {
  const lower = question.toLowerCase();
  if (/\bwhat is|define|meaning of\b/.test(lower)) return 'definition';
  if (/\bsummary|summarize|main idea|overview\b/.test(lower)) return 'summary';
  if (/\blist|bullet|key facts\b/.test(lower)) return 'list';
  if (/\brevise|revision\b/.test(lower)) return 'revision';
  if (/\bhow to|steps|process\b/.test(lower)) return 'howTo';
  if (/\bformula|equation\b/.test(lower)) return 'formula';
  if (/\bcompare|difference|versus|vs\b/.test(lower)) return 'comparison';
  if (/\brelationship|connected|linked\b/.test(lower)) return 'relationship';
  return 'general';
}

function rewriteNotebookSentences(sentences: string[]) {
  const unique = uniqueStrings(sentences);
  return unique.slice(0, 4).join(' ').trim();
}

function countOverlap(text: string, terms: string[]) {
  const lower = text.toLowerCase();
  return terms.reduce((total, term) => total + (lower.includes(term) ? 1 : 0), 0);
}

function sentenceScore(sentence: string, keywords: string[]) {
  const lower = sentence.toLowerCase();
  const overlap = countOverlap(sentence, keywords);
  return keywords.reduce((total, keyword) => total + (lower.includes(keyword) ? keyword.length : 0), 0) + overlap * 2;
}

function scoreChunk(chunk: string, documentName: string, query: string, keywords: string[]) {
  const lowerChunk = chunk.toLowerCase();
  const lowerName = documentName.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const queryTerms = getQuestionTerms(query);
  const summaryQuery = /\b(what('?s| is) (this|it) about|overview|summary|summarize|main idea|what does this document say|what is this document about)\b/i.test(query);
  const lines = chunk.split('\n').map((line) => line.trim()).filter(Boolean);

  let score = 0;
  if (lowerChunk.includes(lowerQuery)) score += 12;
  if (lowerName.includes(lowerQuery)) score += 6;
  if (queryTerms.length > 0) {
    score += countOverlap(lowerChunk, queryTerms) * 2.5;
    score += countOverlap(lowerName, queryTerms) * 1.5;
  }
  if (/\b(compare|difference|similar|versus|vs)\b/i.test(query) && chunk.length > 120) score += 2;
  if (/\b(step|process|how to|explain)\b/i.test(query) && /first|second|then|next|finally/i.test(chunk)) score += 2;
  if (/\bsummary|summarize|main points|key points|overview\b/i.test(query) && chunk.length > 160) score += 2;
  if (summaryQuery && chunk.length > 180) score += 4;
  if (summaryQuery && lines.some((line) => isHeadingLine(line))) score += 3;
  if (lines.some((line) => isHeadingLine(line))) score += 1.5;

  for (const keyword of keywords) {
    if (lowerChunk.includes(keyword)) score += keyword.length > 5 ? 3 : 2;
    if (lowerName.includes(keyword)) score += 2;
  }

  if (chunk.length < 40) score -= 1;
  return score;
}

function isNotebookSummaryQuery(query: string) {
  return /\b(what('?s| is) (this|it) about|overview|summary|summarize|main idea|main points|key points|what does this document say|what is this document about)\b/i.test(
    query
  );
}

function buildNotebookSummary(matches: NotebookChunkMatch[]) {
  const sentences = uniqueStrings(
    matches
      .slice(0, 5)
      .flatMap((match) => splitIntoSentences(match.chunk))
      .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
      .filter((sentence) => sentence.length >= 35 && sentence.length <= 280)
  ).slice(0, MAX_SUMMARY_SENTENCES);

  if (sentences.length === 0) {
    return matches[0]?.chunk?.trim() ?? '';
  }

  return rewriteNotebookSentences(sentences) || sentences.join(' ');
}

function collectGroundedSentences(matches: NotebookChunkMatch[], keywords: string[]) {
  const pool = matches
    .slice(0, 6)
    .flatMap((match) => splitIntoSentences(match.chunk))
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter((sentence) => sentence.length >= 25 && sentence.length <= 320);

  return uniqueStrings(pool)
    .sort((left, right) => sentenceScore(right, keywords) - sentenceScore(left, keywords))
    .slice(0, 6);
}

function getSourceLabels(matches: NotebookChunkMatch[]) {
  return uniqueStrings(matches.map((match) => match.documentName));
}

function buildBulletList(lines: string[]) {
  return lines.map((line) => `- ${line}`).join('\n');
}

function buildStepList(lines: string[]) {
  return lines.map((line, index) => `${index + 1}. ${line}`).join('\n');
}

function buildNotebookBody(questionType: QuestionType, query: string, sentences: string[], matches: NotebookChunkMatch[]) {
  const topChunk = matches[0]?.chunk?.trim() ?? '';
  const rewritten = rewriteNotebookSentences(sentences);
  const conciseSentences = sentences.slice(0, 4);

  if (isNotebookSummaryQuery(query)) {
    const summary = buildNotebookSummary(matches);
    if (summary) {
      return `Here is the main idea from your Notebook:\n\n${summary}`;
    }
  }

  if (questionType === 'list' || questionType === 'keyFacts' || questionType === 'revision' || questionType === 'summary') {
    const lines = conciseSentences.length > 0 ? conciseSentences : splitIntoSentences(topChunk).slice(0, 4);
    return lines.length > 0 ? buildBulletList(lines) : rewritten || topChunk;
  }

  if (questionType === 'howTo' || questionType === 'formula') {
    const steps = conciseSentences.length > 0 ? conciseSentences : splitIntoSentences(topChunk).slice(0, 3);
    return steps.length > 0 ? buildStepList(steps) : rewritten || topChunk;
  }

  if (questionType === 'comparison' || questionType === 'relationship') {
    const lines = conciseSentences.length > 0 ? conciseSentences : splitIntoSentences(topChunk).slice(0, 4);
    if (lines.length > 0) {
      return `From your Notebook, the clearest comparison points are:\n\n${buildBulletList(lines)}`;
    }
  }

  if (questionType === 'definition') {
    const first = conciseSentences[0] ?? rewritten ?? topChunk;
    const support = conciseSentences.slice(1, 3);
    if (support.length > 0) {
      return `${first}\n\nNotebook support:\n${buildBulletList(support)}`;
    }
    return first;
  }

  return rewritten || conciseSentences.join(' ') || topChunk;
}

function buildLimitedNotebookAnswer(query: string, resolvedQuery: string, matches: NotebookChunkMatch[]): NotebookAnswer {
  const topMatches = matches.slice(0, 3);
  const sources = getSourceLabels(topMatches);
  const evidenceLines = topMatches.map((match) => `${match.documentName}: ${match.chunk.trim()}`).slice(0, 2);
  const followUpNote = resolvedQuery !== query ? 'I used the earlier Notebook context to interpret this follow-up.\n\n' : '';

  return {
    answer:
      `${followUpNote}I found only thin Notebook evidence for "${query}", so I do not want to overstate the answer.\n\nClosest Notebook evidence:\n\n${evidenceLines.join('\n\n')}\n\nTry asking with a title, keyword, section heading, or exact phrase from your Notebook files.`,
    matches: topMatches,
    limited: true,
    status: 'limited',
    sources,
  };
}

function buildNotebookAnswer(query: string, resolvedQuery: string, matches: NotebookChunkMatch[], documentCount: number): NotebookAnswer {
  if (documentCount === 0) {
    return {
      answer: 'Upload at least one Notebook file before sending a message.',
      matches: [],
      limited: true,
      status: 'blocked',
      sources: [],
    };
  }

  if (matches.length === 0) {
    return {
      answer:
        `I searched your Notebook, but I could not find a strong match for "${query}". Try using a heading, key phrase, or exact wording from one of your Notebook files.`,
      matches: [],
      limited: true,
      status: 'limited',
      sources: [],
    };
  }

  const topMatches = matches.slice(0, 4);
  const sources = getSourceLabels(topMatches);
  const keywords = splitKeywords(resolvedQuery);
  const sourceSentences = collectGroundedSentences(topMatches, keywords);
  const questionType = inferQuestionType(query);
  const groundedBody = buildNotebookBody(questionType, query, sourceSentences, topMatches).trim();
  const limited = topMatches[0].score < 8 || sourceSentences.length < 2;
  const followUpNote = resolvedQuery !== query ? 'I used the earlier Notebook context to resolve this follow-up.\n\n' : '';

  if (limited) {
    return buildLimitedNotebookAnswer(query, resolvedQuery, topMatches);
  }

  return {
    answer: `${followUpNote}${groundedBody}\n\nSources: ${sources.join(', ')}`,
    matches: topMatches,
    limited: false,
    status: 'grounded',
    sources,
  };
}

function getAssetKind(asset: { name: string; mimeType?: string }) {
  const extension = getExtension(asset.name);
  const mimeType = asset.mimeType?.toLowerCase() ?? '';
  const isImage = IMAGE_FILE_EXTENSIONS.has(extension) || mimeType.startsWith('image/');
  const isPlainText =
    TEXT_FILE_EXTENSIONS.has(extension) ||
    mimeType.startsWith('text/') ||
    mimeType.includes('json') ||
    mimeType.includes('xml') ||
    mimeType.includes('yaml') ||
    mimeType.includes('csv') ||
    mimeType.includes('javascript') ||
    mimeType.includes('typescript') ||
    mimeType.includes('x-shellscript');

  return {
    extension,
    isImage,
    isPlainText,
    isPdf: extension === 'pdf' || mimeType === 'application/pdf',
    isDocx:
      extension === 'docx' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    isDoc: extension === 'doc' || mimeType === 'application/msword',
  };
}

function normalizeNotebookDocuments(rawDocuments: Array<Partial<NotebookDocument>>): NotebookDocument[] {
  return rawDocuments.map((document): NotebookDocument => ({
    id: document.id ?? createId(),
    name: document.name ?? 'Notebook document',
    uri: document.uri ?? '',
    type: document.type ?? 'document',
    size: document.size,
    text: document.text ?? '',
    preview: document.preview ?? buildPreview(document.text ?? ''),
    addedAt: document.addedAt ?? new Date().toISOString(),
    textLength: document.textLength ?? (document.text?.length ?? 0),
    extractionStatus: document.extractionStatus ?? 'good',
    extractionMethod: document.extractionMethod ?? 'plain_text',
    qualityWarnings: document.qualityWarnings ?? [],
  }));
}

async function getNotebookDocumentStore(): Promise<NotebookDocumentStore> {
  const raw = await AsyncStorage.getItem(NOTEBOOK_STORAGE_KEY);
  if (!raw) {
    return { globalDocuments: [], threadDocuments: {} };
  }

  try {
    const parsed = JSON.parse(raw) as
      | Array<Partial<NotebookDocument>>
      | {
          globalDocuments?: Array<Partial<NotebookDocument>>;
          threadDocuments?: Record<string, Array<Partial<NotebookDocument>>>;
        };

    if (Array.isArray(parsed)) {
      return {
        globalDocuments: normalizeNotebookDocuments(parsed),
        threadDocuments: {},
      };
    }

    return {
      globalDocuments: normalizeNotebookDocuments(Array.isArray(parsed.globalDocuments) ? parsed.globalDocuments : []),
      threadDocuments: Object.fromEntries(
        Object.entries(parsed.threadDocuments ?? {}).map(([threadId, documents]) => [
          threadId,
          normalizeNotebookDocuments(Array.isArray(documents) ? documents : []),
        ])
      ),
    };
  } catch {
    return { globalDocuments: [], threadDocuments: {} };
  }
}

async function saveNotebookDocumentStore(store: NotebookDocumentStore) {
  await AsyncStorage.setItem(
    NOTEBOOK_STORAGE_KEY,
    JSON.stringify({
      globalDocuments: store.globalDocuments,
      threadDocuments: store.threadDocuments,
    })
  );
}

export async function getNotebookDocuments() {
  const store = await getNotebookDocumentStore();
  return store.globalDocuments;
}

export async function getNotebookDocumentsForThread(threadId?: string) {
  const store = await getNotebookDocumentStore();
  if (!threadId) {
    return store.globalDocuments;
  }

  return store.threadDocuments[threadId] ?? [];
}

export async function saveNotebookDocuments(documents: NotebookDocument[]) {
  const store = await getNotebookDocumentStore();
  store.globalDocuments = documents;
  await saveNotebookDocumentStore(store);
  return documents;
}

export async function saveNotebookDocumentsForThread(threadId: string, documents: NotebookDocument[]) {
  const store = await getNotebookDocumentStore();
  store.threadDocuments[threadId] = documents;
  await saveNotebookDocumentStore(store);
  return documents;
}

export async function removeNotebookDocument(id: string) {
  const documents = await getNotebookDocuments();
  const updated = documents.filter((document) => document.id !== id);
  await saveNotebookDocuments(updated);
  return updated;
}

export async function clearNotebookDocuments() {
  await AsyncStorage.removeItem(NOTEBOOK_STORAGE_KEY);
}

export async function clearNotebookDocumentsForThread(threadId: string) {
  const store = await getNotebookDocumentStore();
  delete store.threadDocuments[threadId];
  await saveNotebookDocumentStore(store);
}

export async function extractNotebookDocumentFromAsset(asset: {
  uri: string;
  name: string;
  mimeType?: string;
  size?: number;
}) {
  if (!asset.uri?.trim()) {
    throw new Error('The selected file did not include a readable URI.');
  }

  if (!asset.name?.trim()) {
    throw new Error('The selected file did not include a filename.');
  }

  const kind = getAssetKind(asset);
  let text = '';
  let extractionMethod: NotebookDocument['extractionMethod'] = 'binary_fallback';

  if (kind.isPlainText) {
    text = sanitizeExtractedText(await readUtf8File(asset.uri));
    extractionMethod = 'plain_text';
  } else if (kind.isImage) {
    text = await extractTextFromImageOcr(asset.uri);
    extractionMethod = 'ocr';
  } else {
    const bytes = base64ToUint8Array(await readBase64File(asset.uri));
    if (kind.isDocx) {
      text = extractTextFromDocx(bytes);
      extractionMethod = 'docx';
    } else if (kind.isPdf) {
      const extractedPdfText = extractTextFromPdf(bytes);
      text = extractedPdfText;
      extractionMethod = extractedPdfText.length >= 120 ? 'pdf_text' : 'pdf_binary';
    } else if (kind.isDoc) {
      text = extractTextFromLegacyWord(bytes);
      extractionMethod = 'legacy_word';
    } else {
      text = sanitizeExtractedText(extractPrintableRuns(binaryBytesToString(bytes)), { aggressive: true });
      extractionMethod = 'binary_fallback';
    }
  }

  const finalText = text.slice(0, MAX_DOCUMENT_CHARS).trim();
  if (finalText.length < MIN_DOCUMENT_CHARS) {
    throw new Error('Document text extraction produced too little readable text.');
  }
  const quality = assessExtractionQuality(finalText, extractionMethod, asset.name);

  return {
    id: createId(),
    name: asset.name,
    uri: asset.uri,
    type: asset.mimeType ?? (kind.extension || 'document'),
    size: asset.size,
    text: finalText,
    preview: buildPreview(finalText),
    addedAt: new Date().toISOString(),
    textLength: finalText.length,
    extractionStatus: quality.extractionStatus,
    extractionMethod,
    qualityWarnings: quality.qualityWarnings,
  } satisfies NotebookDocument;
}

export function describeNotebookUploadError(assetName: string, error: unknown) {
  const message = getErrorMessage(error);

  if (message === 'Document text extraction produced too little readable text.') {
    return `${assetName}: We could not read enough usable text from this file. If it is a scan or image-based PDF, try a clearer copy or upload an image version for OCR.`;
  }

  if (/Image text recognition is not available/i.test(message)) {
    return `${assetName}: ${message}`;
  }

  return `${assetName}: ${message}`;
}

export async function addNotebookDocuments(newDocuments: NotebookDocument[]) {
  const existing = await getNotebookDocuments();
  const deduped = [...newDocuments, ...existing.filter((item) => !newDocuments.some((doc) => doc.name === item.name))]
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  await saveNotebookDocuments(deduped);
  return deduped;
}

export async function addNotebookDocumentsForThread(threadId: string, newDocuments: NotebookDocument[]) {
  const existing = await getNotebookDocumentsForThread(threadId);
  const deduped = [...newDocuments, ...existing.filter((item) => !newDocuments.some((doc) => doc.name === item.name))]
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  await saveNotebookDocumentsForThread(threadId, deduped);
  return deduped;
}

export async function answerNotebookQuestion(query: string, messages: StoredChatMessage[] = [], threadId?: string) {
  const documents = await getNotebookDocumentsForThread(threadId);
  const trimmed = normalizeUserInput(query.trim());
  const recentMessages = trimNotebookHistory(messages);

  if (!trimmed) {
    return {
      answer: 'Upload at least one Notebook file before sending a message.',
      matches: [],
      limited: true,
      status: 'blocked',
      sources: [],
    } satisfies NotebookAnswer;
  }

  if (documents.length === 0) {
    return {
      answer: 'Upload at least one Notebook file before sending a message.',
      matches: [],
      limited: true,
      status: 'blocked',
      sources: [],
    } satisfies NotebookAnswer;
  }

  const resolvedQuery = resolveNotebookQuery(trimmed, recentMessages);
  const keywords = splitKeywords(resolvedQuery);
  const matches = documents
    .flatMap((document) =>
      chunkText(document.text).map((chunk) => ({
        documentId: document.id,
        documentName: document.name,
        chunk,
        score: scoreChunk(chunk, document.name, resolvedQuery, keywords),
      }))
    )
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_MATCHES);

  return buildNotebookAnswer(trimmed, resolvedQuery, matches, documents.length);
}

export async function searchNotebookContext(query: string, messages: StoredChatMessage[] = [], maxMatches = 6, threadId?: string): Promise<NotebookContextResult> {
  const documents = await getNotebookDocumentsForThread(threadId);
  const trimmed = normalizeUserInput(query.trim());
  const recentMessages = trimNotebookHistory(messages);

  if (!trimmed || documents.length === 0) {
    return {
      matches: [],
      contextText: '',
      hasContent: false,
      primaryDocument: '',
    };
  }

  const resolvedQuery = resolveNotebookQuery(trimmed, recentMessages);
  const keywords = splitKeywords(resolvedQuery);
  const matches = documents
    .flatMap((document) =>
      chunkText(document.text).map((chunk) => ({
        documentId: document.id,
        documentName: document.name,
        chunk,
        score: scoreChunk(chunk, document.name, resolvedQuery, keywords),
      }))
    )
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxMatches);

  return {
    matches,
    contextText: matches.map((match, index) => `[Note ${index + 1}] ${match.documentName}\n${match.chunk}`).join('\n\n'),
    hasContent: matches.length > 0,
    primaryDocument: matches[0]?.documentName || '',
  };
}
