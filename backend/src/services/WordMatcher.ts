export type WordMatchStatus = 'correct' | 'close' | 'incorrect';

export interface WordMatchOptions {
  enablePartialMatch?: boolean;
}

export interface WordMatchResult {
  status: WordMatchStatus;
  normalizedGuess: string;
}

/**
 * Computes Levenshtein edit distance between two normalized strings.
 */
function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);

  for (let i = 1; i <= m; i += 1) {
    let prevDiag = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prevDiag;
      } else {
        dp[j] = 1 + Math.min(prevDiag, dp[j - 1], dp[j]);
      }
      prevDiag = temp;
    }
  }

  return dp[n];
}

/**
 * Server-side word matching service with Unicode normalization,
 * whitespace/punctuation normalization, combination phrase support,
 * and conservative close/partial matching without false positives.
 */
export class WordMatcher {
  /**
   * Normalizes text for fair comparison:
   * - NFKD Unicode decomposition + diacritic removal
   * - Lowercase
   * - Punctuation converted to spaces
   * - Multiple spaces collapsed and trimmed
   */
  public normalize(raw: string): string {
    return raw
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Evaluates a guess against the secret target word/phrase:
   * - 'correct': exact normalized match
   * - 'close': conservative typo tolerance (distance <= 1 for 4–6 chars,
   *            distance <= 2 for >= 7 chars with length diff <= 2) OR matching
   *            one complete >=4-char component word of a combination phrase
   * - 'incorrect': all other non-matching guesses
   */
  public evaluate(
    rawGuess: string,
    secretWord: string,
    options: WordMatchOptions = {}
  ): WordMatchResult {
    const enablePartialMatch = options.enablePartialMatch ?? true;
    const normalizedGuess = this.normalize(rawGuess);
    const normalizedTarget = this.normalize(secretWord);

    if (!normalizedGuess || !normalizedTarget) {
      return { status: 'incorrect', normalizedGuess };
    }

    if (normalizedGuess === normalizedTarget) {
      return { status: 'correct', normalizedGuess };
    }

    if (!enablePartialMatch) {
      return { status: 'incorrect', normalizedGuess };
    }

    // Combination word conservative partial match:
    // Matching a full component word (length >= 4) of a multi-word target counts as 'close'.
    const targetParts = normalizedTarget.split(' ');
    if (targetParts.length > 1) {
      const matchedComponent = targetParts.some(
        (part) => part.length >= 4 && normalizedGuess === part
      );
      if (matchedComponent) {
        return { status: 'close', normalizedGuess };
      }
    }

    if (normalizedGuess.length < 3 || normalizedTarget.length < 4) {
      return { status: 'incorrect', normalizedGuess };
    }

    const lengthDiff = Math.abs(normalizedGuess.length - normalizedTarget.length);
    if (lengthDiff > 2) {
      return { status: 'incorrect', normalizedGuess };
    }

    const distance = levenshteinDistance(normalizedGuess, normalizedTarget);
    const maxDistance =
      normalizedTarget.length >= 7 && normalizedGuess.length >= 5 ? 2 : 1;

    if (distance <= maxDistance) {
      return { status: 'close', normalizedGuess };
    }

    return { status: 'incorrect', normalizedGuess };
  }

  /**
   * Checks whether a general chat message matches or embeds the secret word
   * to prevent secret-word leaks in public chat.
   */
  public containsSecretWord(rawMessage: string, secretWord: string): boolean {
    const normalizedMsg = this.normalize(rawMessage);
    const normalizedTarget = this.normalize(secretWord);
    if (!normalizedMsg || !normalizedTarget) return false;

    if (normalizedMsg === normalizedTarget) return true;
    const paddedMsg = ` ${normalizedMsg} `;
    return paddedMsg.includes(` ${normalizedTarget} `);
  }
}

export const wordMatcher = new WordMatcher();
