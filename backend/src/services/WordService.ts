import type { GameMode, WordCategory } from '../types/domain';

const CURATED_WORD_BANK: Record<Exclude<WordCategory, 'general'>, readonly string[]> = {
  animals: [
    'elephant', 'giraffe', 'penguin', 'dolphin', 'kangaroo',
    'octopus', 'butterfly', 'crocodile', 'flamingo', 'hedgehog',
    'cheetah', 'squirrel', 'peacock', 'platypus', 'turtle',
    'gorilla', 'lobster', 'chameleon', 'reindeer', 'pelican',
    'dolphin', 'walrus', 'panda', 'koala', 'tiger',
    'zebra', 'raccoon', 'owl', 'whale', 'eagle',
    'crab', 'shark', 'camel', 'beaver', 'parrot',
  ],
  objects: [
    'umbrella', 'telescope', 'backpack', 'lighthouse', 'hourglass',
    'headphones', 'compass', 'lantern', 'microscope', 'typewriter',
    'bicycle', 'scissors', 'suitcase', 'microphone', 'paintbrush',
    'calendar', 'keyboard', 'windmill', 'boomerang', 'thermometer',
    'candle', 'anchor', 'ladder', 'camera', 'hammer',
    'mirror', 'rocket', 'guitar', 'trophy', 'kettle',
    'wallet', 'watch', 'helmet', 'bridge', 'pillow',
  ],
  food: [
    'pineapple', 'pancake', 'croissant', 'spaghetti', 'watermelon',
    'hamburger', 'strawberry', 'avocado', 'cupcake', 'pretzel',
    'popcorn', 'lasagna', 'blueberry', 'sandwich', 'dumpling',
    'mushroom', 'broccoli', 'milkshake', 'doughnut', 'cinnamon',
    'pizza', 'taco', 'sushi', 'pretzel', 'waffle',
    'cherry', 'lemon', 'cookie', 'noodle', 'cheese',
    'carrot', 'banana', 'coffee', 'muffin', 'pickle',
  ],
  places: [
    'airport', 'aquarium', 'volcano', 'museum', 'library',
    'hospital', 'stadium', 'pyramid', 'waterfall', 'island',
    'castle', 'lighthouse', 'subway', 'bakery', 'carnival',
    'desert', 'glacier', 'harbor', 'jungle', 'mountain',
    'observatory', 'palace', 'playground', 'restaurant', 'skyscraper',
    'theater', 'university', 'village', 'canyon', 'greenhouse',
    'campsite', 'factory', 'market', 'garden', 'bridge',
  ],
  actions: [
    'swimming', 'juggling', 'climbing', 'painting', 'skateboarding',
    'fishing', 'dancing', 'sleeping', 'cooking', 'gardening',
    'surfing', 'bowling', 'skiing', 'reading', 'singing',
    'jumping', 'sneezing', 'whispering', 'balancing', 'celebrating',
    'driving', 'flying', 'hiking', 'knitting', 'laughing',
    'marching', 'rowing', 'running', 'sailing', 'sculpting',
    'skating', 'stretching', 'typing', 'waving', 'yawning',
  ],
};

const COMBINATION_PREFIXES: readonly string[] = [
  'flying', 'dancing', 'sleeping', 'giant', 'golden',
  'happy', 'invisible', 'jumping', 'tiny', 'rainbow',
  'frozen', 'electric', 'pirate', 'ninja', 'space',
  'musical', 'speedy', 'bouncy', 'hungry', 'royal',
];

function deduplicatePool(words: readonly string[]): string[] {
  return Array.from(new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean)));
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface WordMaskInfo {
  maskedWord: string;
  wordLengths: number[];
  revealableIndices: number[];
}

/**
 * Word management service responsible for curated category pools,
 * combination word synthesis, non-repeating selection, and mask/hint formatting.
 */
export class WordService {
  /**
   * Returns the deduplicated word pool for a given category, falling back
   * cleanly to the full combined word bank if a category is empty or unknown.
   */
  public getPoolForCategory(
    category: WordCategory,
    customWords: string[] = [],
    useCustomWordsOnly = false
  ): string[] {
    const cleanedCustom = deduplicatePool(customWords);
    if (useCustomWordsOnly && cleanedCustom.length > 0) {
      return cleanedCustom;
    }

    const basePool =
      category === 'general' || !CURATED_WORD_BANK[category]?.length
        ? deduplicatePool(Object.values(CURATED_WORD_BANK).flat())
        : deduplicatePool(CURATED_WORD_BANK[category]);

    if (cleanedCustom.length > 0) {
      return deduplicatePool([...cleanedCustom, ...basePool]);
    }

    return basePool;
  }

  /**
   * Generates `count` (1–5) unique word options respecting category, custom words,
   * game mode, and previously used words in the match to avoid immediate repetition.
   */
  public selectWordOptions(options: {
    category: WordCategory;
    gameMode: GameMode;
    count: number;
    usedWords: Set<string>;
    customWords?: string[];
    useCustomWordsOnly?: boolean;
  }): string[] {
    const targetCount = Math.max(1, Math.min(5, Math.floor(options.count)));
    const cleanedCustom = deduplicatePool(options.customWords ?? []);
    const customOnly = Boolean(options.useCustomWordsOnly && cleanedCustom.length > 0);

    if (options.gameMode === 'combination') {
      return this.selectCombinationOptions(
        options.category,
        targetCount,
        options.usedWords,
        cleanedCustom,
        customOnly
      );
    }

    const pool = this.getPoolForCategory(options.category, cleanedCustom, customOnly);
    let freshPool = pool.filter((word) => !options.usedWords.has(word));
    if (freshPool.length === 0) {
      freshPool = pool;
    }

    if (!customOnly && cleanedCustom.length > 0) {
      const freshCustom = shuffleArray(
        cleanedCustom.filter((word) => !options.usedWords.has(word))
      );
      const selected: string[] = [];
      if (freshCustom.length > 0) {
        selected.push(freshCustom[0]);
      }
      const remaining = shuffleArray(
        freshPool.filter((word) => !selected.includes(word))
      );
      selected.push(...remaining.slice(0, Math.max(0, targetCount - selected.length)));
      if (selected.length < targetCount && pool.length >= targetCount) {
        const refill = shuffleArray(pool.filter((w) => !selected.includes(w)));
        selected.push(...refill.slice(0, targetCount - selected.length));
      }
      return shuffleArray(selected);
    }

    const chosen = shuffleArray(freshPool).slice(0, targetCount);
    if (chosen.length < targetCount && !customOnly && pool.length >= targetCount) {
      const refill = shuffleArray(pool.filter((w) => !chosen.includes(w)));
      chosen.push(...refill.slice(0, targetCount - chosen.length));
    }
    return chosen;
  }

  private selectCombinationOptions(
    category: WordCategory,
    count: number,
    usedWords: Set<string>,
    customWords: string[] = [],
    useCustomWordsOnly = false
  ): string[] {
    if (useCustomWordsOnly && customWords.length > 0) {
      const multiWordCustom = customWords.filter((w) => w.includes(' '));
      const singleWordCustom = customWords.filter((w) => !w.includes(' '));
      const candidates: string[] = [...multiWordCustom];
      for (const prefix of shuffleArray(COMBINATION_PREFIXES)) {
        for (const noun of shuffleArray(singleWordCustom)) {
          if (prefix !== noun) {
            candidates.push(`${prefix} ${noun}`);
          }
        }
      }
      const deduped = deduplicatePool(candidates);
      const fresh = deduped.filter((w) => !usedWords.has(w));
      const source = fresh.length > 0 ? fresh : deduped;
      return shuffleArray(source).slice(0, count);
    }

    const nounPool =
      category === 'actions'
        ? deduplicatePool([
            ...customWords.filter((w) => !w.includes(' ')),
            ...CURATED_WORD_BANK.animals,
            ...CURATED_WORD_BANK.objects,
            ...CURATED_WORD_BANK.food,
          ])
        : this.getPoolForCategory(category, customWords, false);

    const prefixPool =
      category === 'actions'
        ? deduplicatePool(CURATED_WORD_BANK.actions)
        : COMBINATION_PREFIXES;

    const candidates: string[] = [];
    const seen = new Set<string>();
    const shuffledPrefixes = shuffleArray(prefixPool);
    const shuffledNouns = shuffleArray(nounPool);

    for (const prefix of shuffledPrefixes) {
      for (const noun of shuffledNouns) {
        if (prefix === noun || noun.includes(' ')) continue;
        const phrase = `${prefix} ${noun}`;
        if (!seen.has(phrase) && !usedWords.has(phrase)) {
          seen.add(phrase);
          candidates.push(phrase);
          if (candidates.length >= count * 4) break;
        }
      }
      if (candidates.length >= count * 4) break;
    }

    // Fallback if all combinations were exhausted in a very long session
    if (candidates.length < count) {
      for (const prefix of shuffledPrefixes) {
        for (const noun of shuffledNouns) {
          const phrase = `${prefix} ${noun}`;
          if (!seen.has(phrase)) {
            seen.add(phrase);
            candidates.push(phrase);
            if (candidates.length >= count) break;
          }
        }
        if (candidates.length >= count) break;
      }
    }

    return shuffleArray(candidates).slice(0, count);
  }

  /**
   * Builds the masked word display preserving spaces between combination words
   * and exposing only indices explicitly present in `revealedIndices`.
   */
  public buildMaskedWord(
    word: string,
    revealedIndices: Set<number> = new Set()
  ): WordMaskInfo {
    const revealableIndices: number[] = [];
    const maskedChars: string[] = [];

    for (let i = 0; i < word.length; i += 1) {
      const ch = word[i];
      if (ch === ' ' || ch === '-') {
        maskedChars.push(ch);
      } else {
        revealableIndices.push(i);
        maskedChars.push(revealedIndices.has(i) ? ch : '_');
      }
    }

    const wordLengths = word
      .split(' ')
      .filter((part) => part.length > 0)
      .map((part) => part.length);

    return {
      maskedWord: maskedChars.join(''),
      wordLengths,
      revealableIndices,
    };
  }
}

export const wordService = new WordService();
