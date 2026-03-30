const COMMON_CORRECTIONS: Record<string, string> = {
  grammer: 'grammar',
  sytem: 'system',
  insatlled: 'installed',
  rephras: 'rephrase',
  summazies: 'summarizes',
  summmarize: 'summarize',
  stiloll: 'still',
  stiolll: 'still',
  na: 'and',
  adn: 'and',
  teh: 'the',
  thier: 'their',
  liberay: 'library',
  thyre: 'their',
  exaplins: 'explains',
  throiugh: 'through',
  repostion: 'reposition',
  showung: 'showing',
  bootom: 'bottom',
  cchats: 'chats',
  prevous: 'previous',
  uou: 'you',
  ofline: 'offline',
  craetes: 'creates',
  latly: 'lately',
  wen: 'when',
};

function collapseRepeatedLetters(word: string) {
  return word.replace(/([a-z])\1{2,}/gi, '$1$1');
}

export function normalizeUserInput(input: string) {
  return input
    .split(/(\s+|[^\w]+)/)
    .map((part) => {
      const lower = part.toLowerCase();
      if (COMMON_CORRECTIONS[lower]) {
        return COMMON_CORRECTIONS[lower];
      }

      if (/^[a-z]+$/i.test(part)) {
        return collapseRepeatedLetters(part);
      }

      return part;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}
