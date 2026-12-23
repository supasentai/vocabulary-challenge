import { gradeAnswer } from './grader.js';
import {
  playCorrectSound,
  playWrongSound,
  playForgotSound,
  playCompleteSound
} from './sound.js';
import {
  computeSummary,
  generateFeedback,
  formatScoreVi,
  formatDuration,
  buildTextSummary,
  downloadTeacherReport
} from './report.js';

const STORAGE_KEY = 'vocab_challenge_state_v2';

// App-level state
let dataset = null;
let selectedTestId = null;

// Active quiz attempt (saved in localStorage)
let attempt = null;

// Completed attempt (kept for results & review mode without altering original score)
let completedAttempt = null;

// Review mode state (separate from original score)
let reviewSession = null;

// Sound preference (enabled by default)
let soundEnabled = true;

// Transient UI state for current question
let currentGraded = false;
let selectedChoice = null;
let timerInterval = null;
let toastTimer = null;

// DOM references
const $ = (id) => document.getElementById(id);

const screens = {
  loading: $('screen-loading'),
  start: $('screen-start'),
  quiz: $('screen-quiz'),
  reviewDone: $('screen-review-done'),
  results: $('screen-results')
};

function showScreen(name) {
  Object.entries(screens).forEach(([key, el]) => {
    el.classList.toggle('active', key === name);
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getTestById(id) {
  return dataset?.tests?.find((t) => t.id === id) || dataset?.tests?.[0];
}

function getQuestionById(test, qId) {
  return test.questions.find((q) => q.id === qId);
}

function saveState() {
  try {
    const payload = {
      studentName: $('student-name')?.value?.trim() || attempt?.studentName || completedAttempt?.studentName || '',
      selectedTestId,
      options: {
        showExplanations: $('opt-explanations')?.checked ?? true,
        shuffle: $('opt-shuffle')?.checked ?? false,
        useTimer: $('opt-timer')?.checked ?? false,
        soundEnabled
      },
      attempt,
      completedAttempt
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatPromptHtml(text) {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .replace(/\*\*(.+?)\*\*/g, '<span class="hl-bold">$1</span>')
    .replace(/_{3,}/g, '<span class="blank-slot" aria-label="chỗ trống">&nbsp;</span>');
}

/* ============================================================================
   Start Screen
   ============================================================================ */

function renderStartScreen(saved) {
  if (dataset.appTitle) $('app-title').textContent = dataset.appTitle;
  if (dataset.appSubtitle) $('app-subtitle').textContent = dataset.appSubtitle;

  if (saved?.studentName && !$('student-name').value) {
    $('student-name').value = saved.studentName;
  }
  if (saved?.options) {
    $('opt-explanations').checked = saved.options.showExplanations !== false;
    $('opt-shuffle').checked = Boolean(saved.options.shuffle);
    $('opt-timer').checked = Boolean(saved.options.useTimer);
    soundEnabled = saved.options.soundEnabled !== false;
    $('opt-sound').checked = soundEnabled;
  } else {
    $('opt-timer').checked = false;
    soundEnabled = true;
    $('opt-sound').checked = true;
  }

  selectedTestId = saved?.selectedTestId && dataset.tests.some((t) => t.id === saved.selectedTestId)
    ? saved.selectedTestId
    : dataset.tests[0].id;

  renderTestSelector();
  updateSelectedTestMeta();
  renderResumeBanner();
  showScreen('start');
}

function renderTestSelector() {
  const container = $('test-selector');
  container.innerHTML = '';

  dataset.tests.forEach((test) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `test-option${test.id === selectedTestId ? ' selected' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(test.id === selectedTestId));
    btn.innerHTML = `
      <div class="test-option-top">
        <span class="test-option-title">${test.title}</span>
        <span class="test-option-badge">${test.questions.length} câu</span>
      </div>
      <div class="test-option-sub">${test.subtitle || `${test.estimatedMinutes || 25} phút`}</div>
    `;
    btn.addEventListener('click', () => {
      selectedTestId = test.id;
      renderTestSelector();
      updateSelectedTestMeta();
      saveState();
    });
    container.appendChild(btn);
  });
}

function updateSelectedTestMeta() {
  const test = getTestById(selectedTestId);
  if (!test) return;
  $('meta-count').textContent = `${test.questions.length} câu`;
  $('meta-time').textContent = $('opt-timer')?.checked
    ? `${test.estimatedMinutes || 25} phút`
    : 'Không giới hạn';
}

function renderResumeBanner() {
  const banner = $('resume-banner');
  if (attempt && !attempt.finished) {
    const test = getTestById(attempt.testId);
    const answered = Object.keys(attempt.records || {}).length;
    const total = attempt.order.length;
    $('resume-text').textContent = `${attempt.studentName} — ${test?.title || 'Bài kiểm tra'} (đã làm ${answered}/${total} câu).`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

/* ============================================================================
   Quiz Flow (Normal & Review Mode)
   ============================================================================ */

function startNewQuiz(testId) {
  const name = $('student-name').value.trim();
  if (!name) {
    $('name-error').classList.remove('hidden');
    $('student-name').focus();
    return;
  }
  $('name-error').classList.add('hidden');

  const test = getTestById(testId || selectedTestId);
  const shuffle = $('opt-shuffle').checked;
  const showExplanations = $('opt-explanations').checked;
  const useTimer = $('opt-timer').checked;

  const baseOrder = test.questions.map((q) => q.id);
  const order = shuffle ? shuffleArray(baseOrder) : baseOrder;

  attempt = {
    testId: test.id,
    studentName: name,
    order,
    currentIndex: 0,
    records: {},
    showExplanations,
    useTimer,
    totalSeconds: (test.estimatedMinutes || 25) * 60,
    remainingSeconds: (test.estimatedMinutes || 25) * 60,
    startedAt: Date.now(),
    elapsedBeforePause: 0,
    finished: false
  };

  reviewSession = null;
  saveState();
  openQuizScreen();
}

function resumeSavedQuiz() {
  if (!attempt || attempt.finished) return;
  attempt.startedAt = Date.now();
  reviewSession = null;
  openQuizScreen();
}

function openQuizScreen() {
  showScreen('quiz');
  updateExpToggleUI();
  updateSoundToggleUI();
  if (!reviewSession && attempt.useTimer) {
    startTimer();
  } else {
    stopTimer();
    $('quiz-timer').classList.add('hidden');
  }
  renderCurrentQuestion();
}

function startTimer() {
  stopTimer();
  const pill = $('quiz-timer');
  pill.classList.remove('hidden');
  updateTimerDisplay();

  timerInterval = setInterval(() => {
    if (!attempt || attempt.finished || reviewSession) {
      stopTimer();
      return;
    }
    attempt.remainingSeconds = Math.max(0, attempt.remainingSeconds - 1);
    updateTimerDisplay();
    if (attempt.remainingSeconds % 5 === 0) {
      saveState();
    }
    if (attempt.remainingSeconds <= 0) {
      stopTimer();
      showToast('Đã hết thời gian 25 phút! Hệ thống đang tổng kết bài làm.');
      finishQuizAttempt();
    }
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function updateTimerDisplay() {
  if (!attempt) return;
  $('timer-display').textContent = formatDuration(attempt.remainingSeconds);
  $('quiz-timer').classList.toggle('timer-low', attempt.remainingSeconds <= 180);
}

function updateExpToggleUI() {
  const isOn = reviewSession ? reviewSession.showExplanations : attempt?.showExplanations;
  const btn = $('btn-toggle-exp');
  btn.classList.toggle('on', Boolean(isOn));
  $('exp-toggle-label').textContent = isOn ? 'Giải thích: Bật' : 'Giải thích: Tắt';
}

function updateSoundToggleUI() {
  const btn = $('btn-toggle-sound');
  if (!btn) return;
  btn.classList.toggle('on', soundEnabled);
  $('sound-toggle-label').textContent = soundEnabled ? '🔊' : '🔇';
  btn.title = soundEnabled ? 'Âm thanh: Đang bật (nhấn để tắt)' : 'Âm thanh: Đang tắt (nhấn để bật)';
}

function getActiveQuestion() {
  if (reviewSession) {
    const test = getTestById(reviewSession.testId);
    const qId = reviewSession.queue[0];
    return qId ? getQuestionById(test, qId) : null;
  }
  const test = getTestById(attempt.testId);
  const qId = attempt.order[attempt.currentIndex];
  return qId ? getQuestionById(test, qId) : null;
}

function updateQuizHeaderStats() {
  if (reviewSession) {
    const mastered = reviewSession.totalInitial - reviewSession.queue.length;
    const remaining = reviewSession.queue.length;
    $('quiz-mode-pill').classList.remove('hidden');
    $('quiz-counter').textContent = `Còn ${remaining} từ`;
    $('quiz-stats').classList.add('hidden');
    $('review-status-bar').classList.remove('hidden');
    $('review-status-text').textContent = `Bạn đã nhớ lại ${mastered}/${reviewSession.totalInitial} từ. Còn ${remaining} từ cần luyện tập.`;

    const pct = reviewSession.totalInitial > 0
      ? Math.round((mastered / reviewSession.totalInitial) * 100)
      : 0;
    $('progress-fill').style.width = `${pct}%`;
    $('progress-track').setAttribute('aria-valuenow', String(pct));
    return;
  }

  $('quiz-mode-pill').classList.add('hidden');
  $('quiz-stats').classList.remove('hidden');
  $('review-status-bar').classList.add('hidden');

  const total = attempt.order.length;
  const currentNum = Math.min(attempt.currentIndex + 1, total);
  $('quiz-counter').textContent = `Câu ${currentNum}/${total}`;

  let correctCount = 0;
  let wrongCount = 0;
  Object.values(attempt.records).forEach((r) => {
    if (r.status === 'correct') correctCount += 1;
    else wrongCount += 1;
  });
  $('stat-correct-val').textContent = String(correctCount);
  $('stat-wrong-val').textContent = String(wrongCount);

  const answered = Object.keys(attempt.records).length;
  const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
  $('progress-fill').style.width = `${pct}%`;
  $('progress-track').setAttribute('aria-valuenow', String(pct));
}

function renderCurrentQuestion() {
  const q = getActiveQuestion();
  if (!q) {
    if (reviewSession) {
      finishReviewSession();
    } else {
      finishQuizAttempt();
    }
    return;
  }

  currentGraded = false;
  selectedChoice = null;
  updateQuizHeaderStats();

  // Animate card subtly
  const card = $('question-card');
  card.classList.remove('card-animate');
  void card.offsetWidth;
  card.classList.add('card-animate');

  $('q-section').textContent = q.section;
  $('q-instruction').textContent = q.sectionInstruction || '';
  $('q-prompt').innerHTML = formatPromptHtml(q.prompt);

  if (q.hint) {
    $('q-hint').innerHTML = `<span>Gợi ý: ${q.hint}</span>`;
    $('q-hint').classList.remove('hidden');
  } else {
    $('q-hint').classList.add('hidden');
  }

  // Input mode: text vs choice
  const textWrap = $('input-text-wrap');
  const choiceWrap = $('input-choice-wrap');
  const inputEl = $('answer-input');

  if (q.inputType === 'choice' && Array.isArray(q.choices)) {
    textWrap.classList.add('hidden');
    choiceWrap.classList.remove('hidden');
    choiceWrap.classList.toggle('choice-grid-4', q.choices.length >= 4);
    choiceWrap.innerHTML = '';

    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    q.choices.forEach((choice, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn';
      btn.dataset.value = choice;
      if (q.choices.length >= 4) {
        const badge = document.createElement('span');
        badge.className = 'choice-letter';
        badge.textContent = letters[idx] || String(idx + 1);
        const label = document.createElement('span');
        label.textContent = choice;
        btn.appendChild(badge);
        btn.appendChild(label);
      } else {
        btn.textContent = choice;
      }
      btn.addEventListener('click', () => {
        if (currentGraded) return;
        selectedChoice = choice;
        choiceWrap.querySelectorAll('.choice-btn').forEach((b) => {
          b.classList.toggle('selected', b.dataset.value === choice);
        });
      });
      choiceWrap.appendChild(btn);
    });
  } else {
    choiceWrap.classList.add('hidden');
    textWrap.classList.remove('hidden');
    inputEl.value = '';
    inputEl.disabled = false;
    inputEl.classList.remove('state-correct', 'state-wrong');
    // Autofocus on desktop (avoid jarring keyboard popup on mobile mid-scroll)
    if (window.innerWidth >= 600) {
      setTimeout(() => inputEl.focus(), 40);
    }
  }

  // Reset actions & feedback
  $('pre-check-actions').classList.remove('hidden');
  $('feedback-panel').classList.add('hidden');

  // If this question in a resumed normal attempt was already graded (edge case), restore feedback
  if (!reviewSession && attempt.records[q.id]) {
    const rec = attempt.records[q.id];
    restoreGradedState(q, rec);
  }
}

function handleCheckAnswer() {
  if (currentGraded) return;
  const q = getActiveQuestion();
  if (!q) return;

  let userAnswer = '';
  if (q.inputType === 'choice') {
    if (!selectedChoice) {
      showToast('Hãy chọn một đáp án trước khi kiểm tra.');
      return;
    }
    userAnswer = selectedChoice;
  } else {
    userAnswer = $('answer-input').value.trim();
    if (!userAnswer) {
      showToast('Hãy nhập câu trả lời hoặc chọn "Chưa nhớ".');
      $('answer-input').focus();
      return;
    }
  }

  const result = gradeAnswer(q, userAnswer);
  applyGradingOutcome(q, userAnswer, result.isCorrect ? 'correct' : 'wrong', result);
}

function handleForgot() {
  if (currentGraded) return;
  const q = getActiveQuestion();
  if (!q) return;

  applyGradingOutcome(q, '', 'forgot', {
    isCorrect: false,
    reason: 'forgot',
    typoNote: null,
    userDiffHtml: null,
    targetDiffHtml: null,
    canSelfEvaluate: false
  });
}

function applyGradingOutcome(q, userAnswer, status, gradeResult) {
  currentGraded = true;

  if (status === 'correct') {
    playCorrectSound(soundEnabled);
  } else if (status === 'wrong') {
    playWrongSound(soundEnabled);
  } else {
    playForgotSound(soundEnabled);
  }

  // Lock input so student cannot change answer after grading
  if (q.inputType === 'choice') {
    $('input-choice-wrap').querySelectorAll('.choice-btn').forEach((btn) => {
      btn.disabled = true;
      const val = btn.dataset.value.toLowerCase();
      if (val === q.answer.toLowerCase()) {
        btn.classList.add('choice-correct');
      } else if (val === userAnswer.toLowerCase() && status !== 'correct') {
        btn.classList.add('choice-wrong');
      }
    });
  } else {
    const inputEl = $('answer-input');
    inputEl.value = userAnswer;
    inputEl.disabled = true;
    if (status === 'correct') inputEl.classList.add('state-correct');
    else if (status === 'wrong') inputEl.classList.add('state-wrong');
  }

  // Record outcome
  if (reviewSession) {
    reviewSession.lastResult = status;
  } else {
    attempt.records[q.id] = {
      status,
      userAnswer,
      selfEvaluated: false,
      reason: gradeResult.reason
    };
    saveState();
  }

  updateQuizHeaderStats();
  renderFeedbackPanel(q, userAnswer, status, gradeResult);
}

function restoreGradedState(q, rec) {
  const gradeResult = rec.status === 'forgot'
    ? { isCorrect: false, reason: 'forgot', typoNote: null, userDiffHtml: null, targetDiffHtml: null, canSelfEvaluate: false }
    : gradeAnswer(q, rec.userAnswer || '');
  currentGraded = true;
  if (q.inputType !== 'choice') {
    $('answer-input').value = rec.userAnswer || '';
    $('answer-input').disabled = true;
    if (rec.status === 'correct') $('answer-input').classList.add('state-correct');
    else if (rec.status === 'wrong') $('answer-input').classList.add('state-wrong');
  } else {
    $('input-choice-wrap').querySelectorAll('.choice-btn').forEach((btn) => {
      btn.disabled = true;
      if (btn.dataset.value.toLowerCase() === q.answer.toLowerCase()) btn.classList.add('choice-correct');
      else if (btn.dataset.value.toLowerCase() === (rec.userAnswer || '').toLowerCase() && rec.status !== 'correct') btn.classList.add('choice-wrong');
    });
  }
  renderFeedbackPanel(q, rec.userAnswer || '', rec.status, {
    ...gradeResult,
    canSelfEvaluate: gradeResult.canSelfEvaluate && !rec.selfEvaluated && rec.status !== 'correct'
  });
}

function renderFeedbackPanel(q, userAnswer, status, gradeResult) {
  $('pre-check-actions').classList.add('hidden');
  const panel = $('feedback-panel');
  panel.classList.remove('hidden', 'fb-correct', 'fb-wrong', 'fb-forgot');

  if (status === 'correct') {
    panel.classList.add('fb-correct');
    $('fb-icon').textContent = '✓';
    $('fb-title').textContent = 'Chính xác!';
    $('fb-comparison').classList.add('hidden');
  } else if (status === 'wrong') {
    panel.classList.add('fb-wrong');
    $('fb-icon').textContent = '✗';
    $('fb-title').textContent = 'Chưa chính xác';
    $('fb-comparison').classList.remove('hidden');

    if (gradeResult.userDiffHtml && gradeResult.targetDiffHtml) {
      $('fb-user-answer').innerHTML = gradeResult.userDiffHtml;
      $('fb-correct-answer').innerHTML = gradeResult.targetDiffHtml;
    } else {
      $('fb-user-answer').textContent = userAnswer;
      $('fb-correct-answer').textContent = q.answer;
    }

    if (gradeResult.typoNote) {
      $('fb-typo-note').textContent = gradeResult.typoNote;
      $('fb-typo-note').classList.remove('hidden');
    } else {
      $('fb-typo-note').classList.add('hidden');
    }
  } else {
    panel.classList.add('fb-forgot');
    $('fb-icon').textContent = '!';
    $('fb-title').textContent = 'Chưa nhớ — Đã thêm vào danh sách ôn tập';
    $('fb-comparison').classList.remove('hidden');
    $('fb-user-answer').textContent = '(Chưa trả lời)';
    $('fb-correct-answer').textContent = q.answer;
    $('fb-typo-note').classList.add('hidden');
  }

  // Self-evaluation option for open Vietnamese translations when not auto-matched
  const selfEvalBox = $('fb-self-eval');
  if (!reviewSession && status === 'wrong' && gradeResult.canSelfEvaluate) {
    selfEvalBox.classList.remove('hidden');
  } else {
    selfEvalBox.classList.add('hidden');
  }

  // Word summary
  $('fb-headword').textContent = q.headword || q.answer;
  $('fb-meaning').textContent = q.meaning || '';
  if (q.ipa) {
    $('fb-ipa').textContent = q.ipa;
    $('fb-ipa').classList.remove('hidden');
  } else {
    $('fb-ipa').classList.add('hidden');
  }

  // Explanation content
  $('fb-explanation').textContent = q.explanation || '';
  $('fb-example-en').textContent = q.exampleEn || '';
  $('fb-example-vi').textContent = q.exampleVi || '';
  if (q.tip) {
    $('fb-tip').textContent = q.tip;
    $('fb-tip-block').classList.remove('hidden');
  } else {
    $('fb-tip-block').classList.add('hidden');
  }

  // Show or hide explanation based on current toggle
  const showExp = reviewSession ? reviewSession.showExplanations : attempt.showExplanations;
  $('fb-explanation-box').classList.toggle('hidden', !showExp);
  $('btn-show-exp-once').classList.toggle('hidden', showExp);

  // Next button label
  const isLastNormal = !reviewSession && attempt.currentIndex >= attempt.order.length - 1;
  const isLastReview = reviewSession && reviewSession.queue.length === 1 && status === 'correct';
  $('btn-next').textContent = isLastNormal
    ? 'Xem kết quả →'
    : isLastReview
      ? 'Hoàn thành ôn tập →'
      : 'Câu tiếp theo →';
}

function handleSelfEvaluateAccept() {
  if (reviewSession || !attempt) return;
  const q = getActiveQuestion();
  if (!q) return;
  const rec = attempt.records[q.id];
  if (!rec || rec.status === 'correct') return;

  rec.status = 'correct';
  rec.selfEvaluated = true;
  saveState();

  $('fb-self-eval').classList.add('hidden');
  const panel = $('feedback-panel');
  panel.classList.remove('fb-wrong');
  panel.classList.add('fb-correct');
  $('fb-icon').textContent = '✓';
  $('fb-title').textContent = 'Đã ghi nhận đúng (Tự đánh giá)';
  $('answer-input').classList.remove('state-wrong');
  $('answer-input').classList.add('state-correct');

  updateQuizHeaderStats();
  showToast('Đã đánh dấu câu này là đúng (Tự đánh giá).');
}

function handleNextQuestion() {
  if (!currentGraded) return;

  if (reviewSession) {
    const currentId = reviewSession.queue.shift();
    if (reviewSession.lastResult !== 'correct') {
      // Re-insert into queue for next round (at the end, or after 2-3 items if queue is long)
      reviewSession.queue.push(currentId);
    }
    if (reviewSession.queue.length === 0) {
      finishReviewSession();
    } else {
      renderCurrentQuestion();
    }
    return;
  }

  if (attempt.currentIndex < attempt.order.length - 1) {
    attempt.currentIndex += 1;
    saveState();
    renderCurrentQuestion();
  } else {
    finishQuizAttempt();
  }
}

function finishQuizAttempt() {
  stopTimer();
  const elapsedNow = Math.floor((Date.now() - (attempt.startedAt || Date.now())) / 1000);
  attempt.durationSec = (attempt.elapsedBeforePause || 0) + Math.max(0, elapsedNow);
  attempt.finished = true;
  attempt.finishedAt = Date.now();

  completedAttempt = JSON.parse(JSON.stringify(attempt));
  attempt = null;
  saveState();
  playCompleteSound(soundEnabled);
  renderResultsScreen();
}

/* ============================================================================
   Results Screen
   ============================================================================ */

function renderResultsScreen() {
  if (!completedAttempt) {
    renderStartScreen(loadSavedState());
    return;
  }

  const test = getTestById(completedAttempt.testId);
  const summary = computeSummary(completedAttempt, test, dataset.pointsPerQuestion || 0.2);
  const feedback = generateFeedback(summary);

  $('res-test-title').textContent = test.title;
  $('res-student-name').textContent = completedAttempt.studentName;
  $('res-score').textContent = formatScoreVi(summary.score);
  $('res-accuracy').textContent = `Chính xác ${summary.accuracy}%`;
  $('res-headline').textContent = feedback.headline;
  $('res-comment').textContent = feedback.comment;

  if (summary.selfEvalCount > 0) {
    $('res-self-eval-note').textContent = `* Bao gồm ${summary.selfEvalCount} câu dịch/nghĩa mở bạn tự đánh giá đúng (được đánh dấu riêng trong bảng đáp án).`;
    $('res-self-eval-note').classList.remove('hidden');
  } else {
    $('res-self-eval-note').classList.add('hidden');
  }

  $('res-correct').textContent = String(summary.correct);
  $('res-wrong').textContent = String(summary.wrong);
  $('res-forgot').textContent = String(summary.forgot);
  $('res-duration').textContent = formatDuration(summary.durationSec);
  $('res-streak').textContent = `${summary.longestStreak} câu`;

  // Render skill breakdown
  const skillsEl = $('skills-breakdown');
  skillsEl.innerHTML = '';
  summary.skills.forEach((sk) => {
    const levelClass = sk.pct >= 80 ? 'high' : sk.pct >= 55 ? 'mid' : 'low';
    const row = document.createElement('div');
    row.className = 'skill-item';
    row.innerHTML = `
      <div class="skill-item-top">
        <span class="skill-name">${sk.label}</span>
        <span class="skill-score">${sk.correct}/${sk.total} (${sk.pct}%)</span>
      </div>
      <div class="skill-bar">
        <div class="skill-bar-fill ${levelClass}" style="width: ${sk.pct}%"></div>
      </div>
    `;
    skillsEl.appendChild(row);
  });

  // Review wrong button
  const reviewBtn = $('btn-review-wrong');
  if (summary.missedCount > 0) {
    reviewBtn.classList.remove('hidden');
    reviewBtn.textContent = `Ôn lại câu sai (${summary.missedCount} câu)`;
  } else {
    reviewBtn.classList.add('hidden');
  }

  // Other test button
  const otherTest = dataset.tests.find((t) => t.id !== test.id);
  const otherBtn = $('btn-other-test');
  if (otherTest) {
    otherBtn.classList.remove('hidden');
    otherBtn.textContent = `Làm ${otherTest.title}`;
  } else {
    otherBtn.classList.add('hidden');
  }

  // Collapse answer sheet by default
  $('all-answers-section').classList.add('hidden');
  renderAnswersList('all');

  showScreen('results');
}

function renderAnswersList(filter = 'all') {
  if (!completedAttempt) return;
  const test = getTestById(completedAttempt.testId);
  const listEl = $('answers-list');
  listEl.innerHTML = '';

  const items = test.questions.filter((q) => {
    const rec = completedAttempt.records[q.id];
    const st = rec?.status || 'forgot';
    if (filter === 'missed') return st !== 'correct';
    if (filter === 'correct') return st === 'correct';
    return true;
  });

  if (items.length === 0) {
    listEl.innerHTML = '<p class="muted" style="text-align:center;padding:12px 0">Không có câu hỏi nào trong mục này.</p>';
    return;
  }

  items.forEach((q) => {
    const rec = completedAttempt.records[q.id];
    const st = rec?.status || 'forgot';
    const badgeText = st === 'correct'
      ? (rec?.selfEvaluated ? 'Đúng • Tự đánh giá' : 'Đúng')
      : st === 'wrong'
        ? 'Sai'
        : 'Chưa nhớ';

    const div = document.createElement('div');
    div.className = `answer-review-item status-${st}`;
    div.innerHTML = `
      <div class="ar-top">
        <span class="ar-num">Câu ${q.number} • ${q.section}</span>
        <span class="ar-status ${st}">${badgeText}</span>
      </div>
      <div class="ar-prompt">${formatPromptHtml(q.prompt)}</div>
      <div class="ar-detail">
        ${st !== 'correct' ? `<div>Bạn trả lời: <span>${rec?.userAnswer ? rec.userAnswer.replace(/</g, '&lt;') : '<em>Chưa nhớ</em>'}</span></div>` : ''}
        <div>Đáp án chuẩn: <strong>${q.answer}</strong> ${q.ipa ? `<span class="muted">(${q.ipa})</span>` : ''}</div>
      </div>
    `;
    listEl.appendChild(div);
  });
}

/* ============================================================================
   Wrong-Answer Review Mode
   ============================================================================ */

function startReviewMode() {
  if (!completedAttempt) return;
  const test = getTestById(completedAttempt.testId);
  const missedIds = test.questions
    .filter((q) => completedAttempt.records[q.id]?.status !== 'correct')
    .map((q) => q.id);

  if (missedIds.length === 0) {
    showToast('Bạn không có câu sai nào cần ôn lại!');
    return;
  }

  reviewSession = {
    testId: test.id,
    queue: shuffleArray(missedIds),
    totalInitial: missedIds.length,
    showExplanations: completedAttempt.showExplanations !== false,
    lastResult: null
  };

  openQuizScreen();
}

function finishReviewSession() {
  const count = reviewSession?.totalInitial || 0;
  reviewSession = null;
  $('review-done-desc').textContent = `Bạn đã nhớ và trả lời đúng lại cả ${count}/${count} từ cần ôn tập. Điểm số bài kiểm tra gốc vẫn được giữ nguyên.`;
  playCompleteSound(soundEnabled);
  showScreen('reviewDone');
}

/* ============================================================================
   Event Listeners & Initialization
   ============================================================================ */

function bindEvents() {
  $('student-name').addEventListener('input', () => {
    $('name-error').classList.add('hidden');
  });

  $('opt-timer').addEventListener('change', () => {
    updateSelectedTestMeta();
    saveState();
  });

  $('opt-sound').addEventListener('change', () => {
    soundEnabled = $('opt-sound').checked;
    updateSoundToggleUI();
    if (soundEnabled) playCorrectSound(true);
    saveState();
  });

  $('btn-toggle-sound').addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    $('opt-sound').checked = soundEnabled;
    updateSoundToggleUI();
    if (soundEnabled) playCorrectSound(true);
    saveState();
  });

  $('btn-start').addEventListener('click', () => startNewQuiz(selectedTestId));
  $('btn-resume').addEventListener('click', resumeSavedQuiz);
  $('btn-discard-saved').addEventListener('click', () => {
    attempt = null;
    saveState();
    renderResumeBanner();
  });

  $('btn-exit-quiz').addEventListener('click', () => {
    if (reviewSession) {
      reviewSession = null;
      renderResultsScreen();
      return;
    }
    if (attempt && !attempt.finished) {
      const elapsedNow = Math.floor((Date.now() - (attempt.startedAt || Date.now())) / 1000);
      attempt.elapsedBeforePause = (attempt.elapsedBeforePause || 0) + Math.max(0, elapsedNow);
      stopTimer();
      saveState();
      showToast('Đã lưu tiến độ bài làm. Bạn có thể tiếp tục bất cứ lúc nào.');
    }
    renderStartScreen(loadSavedState());
  });

  $('btn-toggle-exp').addEventListener('click', () => {
    if (reviewSession) {
      reviewSession.showExplanations = !reviewSession.showExplanations;
    } else if (attempt) {
      attempt.showExplanations = !attempt.showExplanations;
      saveState();
    }
    updateExpToggleUI();
    if (currentGraded) {
      const showExp = reviewSession ? reviewSession.showExplanations : attempt.showExplanations;
      $('fb-explanation-box').classList.toggle('hidden', !showExp);
      $('btn-show-exp-once').classList.toggle('hidden', showExp);
    }
  });

  $('btn-show-exp-once').addEventListener('click', () => {
    $('fb-explanation-box').classList.remove('hidden');
    $('btn-show-exp-once').classList.add('hidden');
  });

  $('btn-check').addEventListener('click', handleCheckAnswer);
  $('btn-forgot').addEventListener('click', handleForgot);
  $('btn-next').addEventListener('click', handleNextQuestion);
  $('btn-self-eval-accept').addEventListener('click', handleSelfEvaluateAccept);

  $('btn-finish-review-early').addEventListener('click', () => {
    reviewSession = null;
    renderResultsScreen();
  });

  $('btn-back-to-results').addEventListener('click', renderResultsScreen);

  // Results actions
  $('btn-review-wrong').addEventListener('click', startReviewMode);

  $('btn-view-all-answers').addEventListener('click', () => {
    const sec = $('all-answers-section');
    const willShow = sec.classList.contains('hidden');
    sec.classList.toggle('hidden', !willShow);
    if (willShow) {
      sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  $('answers-filter').addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-pill');
    if (!btn) return;
    $('answers-filter').querySelectorAll('.filter-pill').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderAnswersList(btn.dataset.filter);
  });

  $('btn-download-report').addEventListener('click', () => {
    if (!completedAttempt) return;
    const test = getTestById(completedAttempt.testId);
    const summary = computeSummary(completedAttempt, test, dataset.pointsPerQuestion || 0.2);
    const feedback = generateFeedback(summary);
    downloadTeacherReport(completedAttempt, test, summary, feedback);
    showToast('Đã tải file kết quả! Bạn có thể gửi file này cho giáo viên.');
  });

  $('btn-copy-summary').addEventListener('click', async () => {
    if (!completedAttempt) return;
    const test = getTestById(completedAttempt.testId);
    const summary = computeSummary(completedAttempt, test, dataset.pointsPerQuestion || 0.2);
    const txt = buildTextSummary(completedAttempt, test, summary);
    try {
      await navigator.clipboard.writeText(txt);
      showToast('Đã sao chép tóm tắt kết quả!');
    } catch {
      showToast('Không thể sao chép tự động, vui lòng dùng nút Tải kết quả.');
    }
  });

  $('btn-retry-test').addEventListener('click', () => {
    if (!completedAttempt) return;
    $('student-name').value = completedAttempt.studentName;
    selectedTestId = completedAttempt.testId;
    startNewQuiz(selectedTestId);
  });

  $('btn-other-test').addEventListener('click', () => {
    if (!completedAttempt) return;
    const other = dataset.tests.find((t) => t.id !== completedAttempt.testId);
    if (!other) return;
    $('student-name').value = completedAttempt.studentName;
    selectedTestId = other.id;
    renderStartScreen(loadSavedState());
  });

  // Keyboard support (Enter to check / advance, 1-3 to pick choice)
  document.addEventListener('keydown', (e) => {
    if (!screens.quiz.classList.contains('active')) return;

    if (e.key === 'Enter') {
      e.preventDefault();
      if (!currentGraded) {
        handleCheckAnswer();
      } else {
        handleNextQuestion();
      }
      return;
    }

    if (!currentGraded && ['1', '2', '3', '4'].includes(e.key)) {
      const q = getActiveQuestion();
      if (q?.inputType === 'choice' && Array.isArray(q.choices)) {
        const idx = Number(e.key) - 1;
        if (q.choices[idx]) {
          selectedChoice = q.choices[idx];
          $('input-choice-wrap').querySelectorAll('.choice-btn').forEach((b) => {
            b.classList.toggle('selected', b.dataset.value === selectedChoice);
          });
        }
      }
    }
  });

  // Save elapsed time cleanly before page unload
  window.addEventListener('beforeunload', () => {
    if (attempt && !attempt.finished) {
      const elapsedNow = Math.floor((Date.now() - (attempt.startedAt || Date.now())) / 1000);
      attempt.elapsedBeforePause = (attempt.elapsedBeforePause || 0) + Math.max(0, elapsedNow);
      attempt.startedAt = Date.now();
      saveState();
    }
  });
}

async function init() {
  bindEvents();
  try {
    const res = await fetch('data/tests.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    dataset = await res.json();

    const saved = loadSavedState();
    if (saved?.attempt && !saved.attempt.finished) {
      attempt = saved.attempt;
    }
    if (saved?.completedAttempt) {
      completedAttempt = saved.completedAttempt;
    }

    renderStartScreen(saved);
  } catch (err) {
    screens.loading.innerHTML = `
      <div class="loader-card">
        <p style="color:#dc2626;font-weight:700">Không thể tải dữ liệu câu hỏi.</p>
        <p class="muted">${err.message}</p>
      </div>
    `;
  }
}

init();
