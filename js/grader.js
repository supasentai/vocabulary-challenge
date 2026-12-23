/**
 * Smart grading engine for Vocabulary Challenge.
 * - Case-insensitive, trims extra spaces, normalizes curly apostrophes.
 * - Optional trailing punctuation tolerance (. ! ?).
 * - Accepts US/UK spelling variants and equivalent answers from question.accepted.
 * - Strictly rejects English spelling errors as correct, while detecting exact typos
 *   and distinguishing spelling typos from confusable/wrong-meaning words.
 */

export function normalizeText(str, { stripEndPunctuation = true } = {}) {
  if (!str) return '';
  let s = str
    .normalize('NFC')
    .replace(/[\u2018\u2019\u201A\u201B\u2032`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (stripEndPunctuation) {
    s = s.replace(/[.!?]+$/g, '').trim();
  }
  return s;
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,      // deletion
        dp[i][j - 1] + 1,      // insertion
        dp[i - 1][j - 1] + cost // substitution
      );
    }
  }
  return { dist: dp[m][n], dp };
}

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Aligns user input against expected target to produce highlighted HTML and
 * a concise Vietnamese typo explanation (e.g. 'Bạn còn thiếu chữ "r".').
 */
function analyzeSpellingDiff(userNorm, targetNorm) {
  const { dist, dp } = levenshtein(userNorm, targetNorm);
  const maxLen = Math.max(userNorm.length, targetNorm.length);
  const similarity = maxLen === 0 ? 1 : 1 - dist / maxLen;

  // Only treat as a spelling typo if reasonably close
  if (dist === 0 || dist > 3 || similarity < 0.55) {
    return null;
  }

  // Backtrack edit operations
  let i = userNorm.length;
  let j = targetNorm.length;
  const ops = [];

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && userNorm[i - 1] === targetNorm[j - 1]) {
      ops.push({ type: 'eq', u: userNorm[i - 1], t: targetNorm[j - 1] });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      ops.push({ type: 'sub', u: userNorm[i - 1], t: targetNorm[j - 1] });
      i--;
      j--;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      ops.push({ type: 'ins', t: targetNorm[j - 1] }); // missing in user input
      j--;
    } else {
      ops.push({ type: 'del', u: userNorm[i - 1] }); // extra in user input
      i--;
    }
  }
  ops.reverse();

  // Check for adjacent transposition (e.g. angle vs angel)
  const missing = ops.filter((o) => o.type === 'ins').map((o) => o.t);
  const extra = ops.filter((o) => o.type === 'del').map((o) => o.u);
  const subs = ops.filter((o) => o.type === 'sub');

  let userHtml = '';
  let targetHtml = '';

  for (const op of ops) {
    if (op.type === 'eq') {
      userHtml += escapeHtml(op.u);
      targetHtml += escapeHtml(op.t);
    } else if (op.type === 'sub') {
      userHtml += `<span class="diff-err">${escapeHtml(op.u)}</span>`;
      targetHtml += `<span class="diff-miss">${escapeHtml(op.t)}</span>`;
    } else if (op.type === 'ins') {
      targetHtml += `<span class="diff-miss">${escapeHtml(op.t)}</span>`;
    } else if (op.type === 'del') {
      userHtml += `<span class="diff-err">${escapeHtml(op.u)}</span>`;
    }
  }

  let note = 'Bạn viết gần đúng nhưng còn lỗi chính tả. Hãy xem kỹ các chữ cái được tô sáng.';
  if (missing.length === 1 && extra.length === 0 && subs.length === 0) {
    note = `Lỗi chính tả: bạn còn thiếu chữ "${missing[0]}".`;
  } else if (extra.length === 1 && missing.length === 0 && subs.length === 0) {
    note = `Lỗi chính tả: bạn viết thừa chữ "${extra[0]}".`;
  } else if (subs.length === 1 && missing.length === 0 && extra.length === 0) {
    note = `Lỗi chính tả: bạn viết nhầm chữ "${subs[0].u}" thành "${subs[0].t}" (đúng phải là "${subs[0].t}").`;
  } else if (missing.length > 0 && extra.length === 0 && subs.length === 0) {
    note = `Lỗi chính tả: bạn còn thiếu các chữ "${missing.join('", "')}".`;
  } else if (extra.length > 0 && missing.length === 0 && subs.length === 0) {
    note = `Lỗi chính tả: bạn viết thừa các chữ "${extra.join('", "')}".`;
  }

  return {
    userHtml,
    targetHtml,
    note,
    dist
  };
}

/**
 * Grades a student's answer against a question object.
 * Returns:
 * {
 *   isCorrect: boolean,
 *   reason: 'exact' | 'confusable' | 'typo' | 'wrong',
 *   typoNote: string | null,
 *   userDiffHtml: string | null,
 *   targetDiffHtml: string | null,
 *   canSelfEvaluate: boolean
 * }
 */
export function gradeAnswer(question, rawInput) {
  const userNorm = normalizeText(rawInput, { stripEndPunctuation: true });
  const rawAccepted = [...(question.accepted || []), question.answer].filter(Boolean);
  const acceptedList = rawAccepted.map((a) =>
    normalizeText(a, { stripEndPunctuation: true })
  );

  // 1. Exact match against any accepted answer (case-insensitive, trimmed, punctuation-tolerant)
  if (acceptedList.includes(userNorm)) {
    return {
      isCorrect: true,
      reason: 'exact',
      typoNote: null,
      userDiffHtml: null,
      targetDiffHtml: null,
      canSelfEvaluate: false
    };
  }

  // 2. Check known confusable words first (wrong meaning/word form, NOT a mere typo!)
  if (Array.isArray(question.confusables)) {
    const confNorms = question.confusables.map((c) => normalizeText(c));
    if (confNorms.includes(userNorm)) {
      return {
        isCorrect: false,
        reason: 'confusable',
        typoNote: `Sai nghĩa / sai dạng từ: "${rawInput.trim()}" là một từ khác dễ gây nhầm lẫn với "${question.answer}".`,
        userDiffHtml: null,
        targetDiffHtml: null,
        canSelfEvaluate: false
      };
    }
  }

  // Special helpful hint if student typed "20th" for "twentieth"
  if (question.answer === 'twentieth' && userNorm === '20th') {
    return {
      isCorrect: false,
      reason: 'wrong',
      typoNote: 'Hãy viết đầy đủ bằng chữ cái tiếng Anh: "twentieth" (không viết tắt dạng số "20th").',
      userDiffHtml: null,
      targetDiffHtml: null,
      canSelfEvaluate: false
    };
  }

  // 3. For English-target questions, analyze spelling typos against closest accepted answer
  const isEnglishTarget = !question.allowSelfEval;
  if (isEnglishTarget && userNorm.length > 0) {
    let bestDiff = null;
    for (const acc of acceptedList) {
      const diff = analyzeSpellingDiff(userNorm, acc);
      if (diff && (!bestDiff || diff.dist < bestDiff.dist)) {
        bestDiff = diff;
      }
    }
    if (bestDiff) {
      return {
        isCorrect: false,
        reason: 'typo',
        typoNote: bestDiff.note,
        userDiffHtml: bestDiff.userHtml,
        targetDiffHtml: bestDiff.targetHtml,
        canSelfEvaluate: false
      };
    }
  }

  // 4. General wrong answer (offer self-evaluation if Vietnamese meaning/open translation)
  return {
    isCorrect: false,
    reason: 'wrong',
    typoNote: null,
    userDiffHtml: null,
    targetDiffHtml: null,
    canSelfEvaluate: Boolean(question.allowSelfEval && userNorm.length > 0)
  };
}
