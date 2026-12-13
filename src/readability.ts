// StealthHumanizer v2 - Readability Metrics

import { ReadabilityScores } from './types';

function countSyllables(word: string): number {
  word = word.toLowerCase().replace(/[^a-z]/g, '');
  if (word.length <= 3) return 1;
  
  word = word.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '');
  word = word.replace(/^y/, '');
  
  const matches = word.match(/[aeiouy]{1,2}/g);
  return matches ? matches.length : 1;
}

function countSentences(text: string): number {
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 0);
  return Math.max(sentences.length, 1);
}

function getWords(text: string): string[] {
  return text.split(/\s+/).filter(w => w.length > 0);
}

// German is detected from its own function words and letters, because the
// Flesch constants are language-specific: the English formula scores German far
// too low, since German words carry more syllables.
function looksGerman(text: string): boolean {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 8) return false;
  const markers = new Set(['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'ein', 'eine', 'mit', 'für',
    'auf', 'zu', 'den', 'dem', 'des', 'sich', 'wir', 'sie', 'es', 'war', 'hat', 'wird', 'werden', 'von']);
  const hits = words.filter(w => markers.has(w.replace(/[^a-zäöüß]/g, ''))).length;
  return hits / words.length > 0.12 || /[äöüß]/.test(text);
}

// French and Italian have their own Flesch constants. Kandel & Moles for French
// (207 − 1.015×ASL − 73.6×ASW); Flesch-Vacca for Italian
// (206 − 0.6×words-per-sentence − syllables per 100 words).
function looksFrench(text: string): boolean {
  if (!/[àâçéèêëîïôûùœ]/.test(text)) return false;
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const markers = new Set(['le', 'la', 'les', 'des', 'et', 'est', 'pas', 'que', 'qui', 'pour', 'dans',
    'une', 'du', 'au', 'aux', 'il', 'elle', 'nous', 'vous', 'ce', 'cette']);
  const hits = words.filter(w => markers.has(w.replace(/[^a-zàâçéèêëîïôûùœ]/g, ''))).length;
  return words.length > 0 && hits / words.length > 0.12;
}

function looksItalian(text: string): boolean {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 8) return false;
  const markers = new Set(['il', 'la', 'le', 'gli', 'di', 'che', 'e', 'è', 'non', 'per', 'con', 'una',
    'del', 'della', 'dei', 'nel', 'nella', 'sono', 'ha', 'si', 'ma', 'anche', 'come', 'più']);
  const hits = words.filter(w => markers.has(w.replace(/[^a-zàèéìòù]/g, ''))).length;
  const frenchish = /[çœ]|\b(?:des|une|dans|pour|avec)\b/.test(text.toLowerCase());
  return !frenchish && hits / words.length > 0.12;
}

export type ReadabilityLanguage = 'de' | 'fr' | 'it';

// The detector already knows which language it is looking at, so it can pass it
// in. When it does not, the light local checks below decide.
export function calculateReadability(text: string, language?: ReadabilityLanguage): ReadabilityScores {
  const words = getWords(text);
  const sentences = countSentences(text);
  const totalWords = Math.max(words.length, 1);
  const totalSyllables = words.reduce((sum, word) => sum + countSyllables(word), 0);
  // Italian and French merge common diphthongs into one syllable (uo, ie, ia,
  // au, eu, ou …). Without this the English counter over-counts Romance words by
  // about a quarter and every Italian text looks hard.
  const romanceSyllables = (() => {
    let total = 0;
    for (const raw of words) {
      const w = raw.toLowerCase().replace(/[^a-zàâçéèêëîïôûùüÿœ]/g, '');
      if (!w) { total += 1; continue; }
      const groups = (w.match(/[aeiouyàâçéèêëîïôûùüÿœ]{1,2}/g) || []).length;
      const diphthongs = (w.match(/(?:[iu][aeoàéè]|[aeoàéè][iu]|au|eu|ou|ai|ei|oi)/g) || []).length;
      total += Math.max(1, groups - diphthongs);
    }
    return total;
  })();
  const avgWordsPerSentence = totalWords / sentences;
  const avgSyllablesPerWord = totalSyllables / totalWords;

  // Our syllable counter is a letter-counting estimate, not a phonetic one, and
  // it over-counts French and Italian by roughly a quarter against published
  // syllable norms. This factor brings it back to about two syllables per word
  // for plain prose; it is a calibration of the counter, not of the formula.
  const ROMANCE_CALIBRATION = 0.8;

  // Each language gets its own Flesch constants, because the English formula
  // scores German, French and Italian far too low.
  const german = language ? language === 'de' : looksGerman(text);
  const french = language ? language === 'fr' : !german && looksFrench(text);
  const italian = language ? language === 'it' : !german && !french && looksItalian(text);
  const fleschRaw = german
    ? 180 - avgWordsPerSentence - (58.5 * avgSyllablesPerWord)
    : french
      ? 207 - (1.015 * avgWordsPerSentence) - (73.6 * (romanceSyllables * ROMANCE_CALIBRATION / totalWords))
      : italian
        ? 206 - (0.6 * ((romanceSyllables * ROMANCE_CALIBRATION / totalWords) * 100)) - avgWordsPerSentence
        : 206.835 - (1.015 * avgWordsPerSentence) - (84.6 * avgSyllablesPerWord);
  const fleschReadingEase = Math.max(0, Math.min(100, fleschRaw));

  // Flesch-Kincaid Grade Level
  const fleschKincaidGrade = Math.max(0,
    (0.39 * avgWordsPerSentence) + (11.8 * avgSyllablesPerWord) - 15.59
  );

  // Coleman-Liau Index
  const charCount = words.join('').length;
  const avgCharsPerWord = charCount / totalWords;
  const L = avgCharsPerWord * 100;
  const S = (sentences / totalWords) * 100;
  const colemanLiauIndex = (0.0588 * L) - (0.296 * S) - 15.8;

  // Reading time (avg adult reads ~200-250 words per minute)
  const readingTimeMinutes = totalWords / 225;

  return {
    language: german ? 'de' : french ? 'fr' : italian ? 'it' : 'en',
    fleschReadingEase: Math.round(fleschReadingEase * 10) / 10,
    fleschKincaidGrade: Math.round(fleschKincaidGrade * 10) / 10,
    colemanLiauIndex: Math.round(colemanLiauIndex * 10) / 10,
    avgWordsPerSentence: Math.round(avgWordsPerSentence * 10) / 10,
    avgSyllablesPerWord: Math.round(avgSyllablesPerWord * 10) / 10,
    readingTimeMinutes: Math.round(readingTimeMinutes * 10) / 10,
    totalSentences: sentences,
    totalWords: words.length,
    totalSyllables: totalSyllables,
  };
}

// Every language gets its own bands, because the scales do not line up: German
// (Amstad) and Italian (Flesch-Vacca) score lower than English for the same
// plainness, and French (Kandel-Moles) lower again. Each set below keeps the
// published scale, but names the band a reader of that language would expect.
type Band = { min: number; label: string; color: string };

const BANDS: Record<'en' | 'de' | 'fr' | 'it', Band[]> = {
  // English Flesch, unchanged.
  en: [
    { min: 90, label: 'Very Easy', color: 'text-green-400' },
    { min: 80, label: 'Easy', color: 'text-green-300' },
    { min: 70, label: 'Fairly Easy', color: 'text-yellow-300' },
    { min: 60, label: 'Standard', color: 'text-yellow-400' },
    { min: 50, label: 'Fairly Difficult', color: 'text-orange-400' },
    { min: 30, label: 'Difficult', color: 'text-red-400' },
    { min: 0, label: 'Very Difficult', color: 'text-red-500' },
  ],
  // Amstad's German table: mittelschwer 50-60, mittelleicht 60-70, leicht 70-80,
  // sehr leicht 80-90.
  de: [
    { min: 80, label: 'Very Easy', color: 'text-green-400' },
    { min: 70, label: 'Easy', color: 'text-green-300' },
    { min: 60, label: 'Fairly Easy', color: 'text-yellow-300' },
    { min: 50, label: 'Standard', color: 'text-yellow-400' },
    { min: 40, label: 'Fairly Difficult', color: 'text-orange-400' },
    { min: 20, label: 'Difficult', color: 'text-red-400' },
    { min: 0, label: 'Very Difficult', color: 'text-red-500' },
  ],
  // Kandel-Moles keeps the Flesch numbering: facile 80-90, très facile 90+.
  fr: [
    { min: 90, label: 'Very Easy', color: 'text-green-400' },
    { min: 80, label: 'Easy', color: 'text-green-300' },
    { min: 70, label: 'Fairly Easy', color: 'text-yellow-300' },
    { min: 60, label: 'Standard', color: 'text-yellow-400' },
    { min: 50, label: 'Fairly Difficult', color: 'text-orange-400' },
    { min: 30, label: 'Difficult', color: 'text-red-400' },
    { min: 0, label: 'Very Difficult', color: 'text-red-500' },
  ],
  // Flesch-Vacca: medio 60-70, abbastanza facile 70-80, facile 80-90,
  // molto facile 90-100; abbastanza difficile 50-60, difficile 30-50.
  it: [
    { min: 90, label: 'Very Easy', color: 'text-green-400' },
    { min: 80, label: 'Easy', color: 'text-green-300' },
    { min: 70, label: 'Fairly Easy', color: 'text-yellow-300' },
    { min: 60, label: 'Standard', color: 'text-yellow-400' },
    { min: 50, label: 'Fairly Difficult', color: 'text-orange-400' },
    { min: 30, label: 'Difficult', color: 'text-red-400' },
    { min: 0, label: 'Very Difficult', color: 'text-red-500' },
  ],
};

export function getReadabilityLabel(
  score: number,
  language: 'en' | 'de' | 'fr' | 'it' = 'en',
): { label: string; color: string } {
  const bands = BANDS[language] ?? BANDS.en;
  return bands.find(b => score >= b.min) ?? bands[bands.length - 1];
}

// The score itself is reported on its own scale; this says which scale that is,
// so a German 65 is never read as an English 65.
export function getBandName(language: 'en' | 'de' | 'fr' | 'it'): string {
  return language === 'de' ? 'Amstad (German)'
    : language === 'fr' ? 'Kandel-Moles (French)'
    : language === 'it' ? 'Flesch-Vacca (Italian)'
    : 'Flesch (English)';
}

export function getGradeLevelDescription(grade: number): string {
  if (grade <= 5) return 'Elementary school level';
  if (grade <= 8) return 'Middle school level';
  if (grade <= 12) return 'High school level';
  if (grade <= 16) return 'College level';
  return 'Graduate level';
}
