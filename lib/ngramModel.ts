import AsyncStorage from '@react-native-async-storage/async-storage';

interface NGramModel {
  bigrams: Record<string, Record<string, number>>;
  trigrams: Record<string, Record<string, number>>;
  wordFrequency: Record<string, number>;
  vocabulary: string[];
  builtFrom: string[];
}

export class NGramLanguageModel {
  private model: NGramModel = {
    bigrams: {},
    trigrams: {},
    wordFrequency: {},
    vocabulary: [],
    builtFrom: [],
  };

  buildFromContent(packs: any[]): void {
    const allText = packs
      .flatMap((pack) => (pack.topics || []).map((topic: any) => topic.fullText || topic.content || ''))
      .join(' ');

    const words = this.tokenize(allText);
    this.model = {
      bigrams: {},
      trigrams: {},
      wordFrequency: {},
      vocabulary: [],
      builtFrom: [],
    };

    for (const word of words) {
      this.model.wordFrequency[word] = (this.model.wordFrequency[word] || 0) + 1;
    }

    for (let index = 0; index < words.length - 1; index += 1) {
      const key = words[index];
      const next = words[index + 1];
      if (!this.model.bigrams[key]) this.model.bigrams[key] = {};
      this.model.bigrams[key][next] = (this.model.bigrams[key][next] || 0) + 1;
    }

    for (let index = 0; index < words.length - 2; index += 1) {
      const key = `${words[index]} ${words[index + 1]}`;
      const next = words[index + 2];
      if (!this.model.trigrams[key]) this.model.trigrams[key] = {};
      this.model.trigrams[key][next] = (this.model.trigrams[key][next] || 0) + 1;
    }

    this.model.vocabulary = Object.keys(this.model.wordFrequency).filter((word) => this.model.wordFrequency[word] > 2);
    this.model.builtFrom = packs.map((pack) => pack.id);
    void this.saveModel();
  }

  predictNextWord(context: string): string | null {
    const words = context.toLowerCase().split(' ').filter(Boolean);
    const lastTwo = words.slice(-2).join(' ');
    const lastOne = words[words.length - 1];

    if (this.model.trigrams[lastTwo]) {
      return this.sampleFromDistribution(this.model.trigrams[lastTwo]);
    }
    if (lastOne && this.model.bigrams[lastOne]) {
      return this.sampleFromDistribution(this.model.bigrams[lastOne]);
    }
    return null;
  }

  smoothSentence(sentence: string): string {
    const words = sentence.split(' ').filter(Boolean);
    if (words.length === 0) return sentence;

    const smoothed: string[] = [words[0]];
    for (let index = 1; index < words.length; index += 1) {
      const context = smoothed.slice(-2).join(' ');
      const predicted = this.predictNextWord(context);
      if (predicted && this.isSimilarMeaning(predicted, normalizeWord(words[index]))) {
        smoothed.push(matchCase(words[index], predicted));
      } else {
        smoothed.push(words[index]);
      }
    }
    return smoothed.join(' ');
  }

  generatePhrase(seedWord: string, length: number): string {
    const words = [seedWord];
    for (let index = 0; index < length - 1; index += 1) {
      const next = this.predictNextWord(words.slice(-2).join(' '));
      if (!next) break;
      words.push(next);
    }
    return words.join(' ');
  }

  async saveModel(): Promise<void> {
    try {
      await AsyncStorage.setItem('ngram_model', JSON.stringify(this.model));
    } catch {}
  }

  async loadModel(): Promise<boolean> {
    try {
      const raw = await AsyncStorage.getItem('ngram_model');
      if (raw) {
        this.model = JSON.parse(raw);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  isBuilt(): boolean {
    return this.model.vocabulary.length > 0;
  }

  getPacksCovered(): string[] {
    return this.model.builtFrom;
  }

  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 1);
  }

  private isSimilarMeaning(word1: string, word2: string): boolean {
    if (word1 === word2) return true;
    const freq1 = this.model.wordFrequency[word1] || 0;
    const freq2 = this.model.wordFrequency[word2] || 0;
    return Math.abs(freq1 - freq2) < 5;
  }

  private sampleFromDistribution(distribution: Record<string, number>): string {
    const total = Object.values(distribution).reduce((sum, count) => sum + count, 0);
    let random = Math.random() * total;
    for (const [word, count] of Object.entries(distribution)) {
      random -= count;
      if (random <= 0) return word;
    }
    return Object.keys(distribution)[0];
  }
}

function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[^a-z]/g, '');
}

function matchCase(source: string, target: string): string {
  if (!source) return target;
  if (source === source.toUpperCase()) return target.toUpperCase();
  if (source[0] === source[0].toUpperCase()) return target.charAt(0).toUpperCase() + target.slice(1);
  return target;
}

export const ngramModel = new NGramLanguageModel();
