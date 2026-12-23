/**
 * Results analysis, personalized feedback, and teacher report exporter.
 */

export const SKILL_META = [
  { key: 'en_recall', label: 'Khả năng nhớ từ tiếng Anh' },
  { key: 'vi_meaning', label: 'Khả năng nhớ nghĩa tiếng Việt' },
  { key: 'context_use', label: 'Khả năng sử dụng từ trong ngữ cảnh' },
  { key: 'confusables', label: 'Khả năng phân biệt từ dễ nhầm' },
  { key: 'writing_translation', label: 'Khả năng viết câu & dịch tình huống' }
];

export function formatScoreVi(score) {
  return score.toFixed(1).replace('.', ',');
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeSummary(attempt, test, pointsPerQuestion = 0.2) {
  const total = test.questions.length;
  const qMap = new Map(test.questions.map((q) => [q.id, q]));

  let correct = 0;
  let wrong = 0;
  let forgot = 0;
  let selfEvalCount = 0;
  let longestStreak = 0;
  let currentStreak = 0;

  const skillStats = {};
  for (const s of SKILL_META) {
    skillStats[s.key] = { key: s.key, label: s.label, correct: 0, total: 0, pct: 0 };
  }

  for (const q of test.questions) {
    if (skillStats[q.skill]) {
      skillStats[q.skill].total += 1;
    }
  }

  // Compute streak in the order the student answered
  for (const qId of attempt.order) {
    const rec = attempt.records[qId];
    const q = qMap.get(qId);
    if (!q) continue;

    if (rec && rec.status === 'correct') {
      correct += 1;
      if (rec.selfEvaluated) selfEvalCount += 1;
      currentStreak += 1;
      if (currentStreak > longestStreak) longestStreak = currentStreak;
      if (skillStats[q.skill]) skillStats[q.skill].correct += 1;
    } else if (rec && rec.status === 'wrong') {
      wrong += 1;
      currentStreak = 0;
    } else {
      forgot += 1;
      currentStreak = 0;
    }
  }

  const skills = SKILL_META.map((s) => {
    const st = skillStats[s.key];
    st.pct = st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0;
    return st;
  }).filter((s) => s.total > 0);

  const score = Math.round(correct * pointsPerQuestion * 10) / 10;
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
  const missedCount = wrong + forgot;

  return {
    total,
    correct,
    wrong,
    forgot,
    missedCount,
    selfEvalCount,
    score,
    accuracy,
    longestStreak,
    durationSec: attempt.durationSec || 0,
    skills
  };
}

export function generateFeedback(summary) {
  const { score, missedCount, skills } = summary;
  const byKey = Object.fromEntries(skills.map((s) => [s.key, s]));

  let headline = 'Cần ôn tập thêm!';
  if (score >= 9) headline = 'Xuất sắc! Ghi nhớ từ vựng rất vững!';
  else if (score >= 7.5) headline = 'Làm bài rất tốt!';
  else if (score >= 5.5) headline = 'Khá tốt, hãy củng cố thêm nhé!';

  if (missedCount === 0) {
    return {
      headline: 'Hoàn hảo 10/10!',
      comment: 'Bạn trả lời chính xác toàn bộ các câu hỏi mà không sai câu nào. Hãy thử sức với bài kiểm tra còn lại để kiểm chứng thêm nhé!'
    };
  }

  const sorted = [...skills].sort((a, b) => a.pct - b.pct);
  const weakest = sorted[0];
  const strongest = sorted[sorted.length - 1];

  const viPct = byKey.vi_meaning?.pct ?? 0;
  const enPct = byKey.en_recall?.pct ?? 0;

  let comment = '';
  if (viPct >= 75 && enPct < 70) {
    comment = `Bạn nhớ nghĩa tiếng Việt khá tốt (${viPct}%) nhưng vẫn còn nhầm lẫn khi tự viết từ tiếng Anh (${enPct}%). Hãy nhấn "Ôn lại câu sai" để luyện lại ${missedCount} từ chưa vững.`;
  } else if (strongest.pct - weakest.pct >= 20) {
    comment = `Điểm mạnh của bạn là "${strongest.label.toLowerCase()}" (${strongest.pct}%), nhưng cần chú ý cải thiện "${weakest.label.toLowerCase()}" (${weakest.pct}%). Hãy ôn lại ${missedCount} câu chưa đúng bên dưới.`;
  } else if (score >= 8) {
    comment = `Bạn nắm từ vựng khá chắc ở hầu hết các kỹ năng. Chỉ còn ${missedCount} câu cần xem lại để đạt điểm tối đa.`;
  } else {
    comment = `Bạn trả lời đúng ${summary.correct}/${summary.total} câu. Hãy dùng chế độ "Ôn lại câu sai" để luyện tập lại ${missedCount} câu chưa chắc chắn nhé.`;
  }

  return { headline, comment };
}

export function buildTextSummary(attempt, test, summary) {
  const dateStr = new Date(attempt.finishedAt || Date.now()).toLocaleString('vi-VN');
  const lines = [
    `KẾT QUẢ VOCABULARY CHALLENGE`,
    `----------------------------`,
    `Học sinh: ${attempt.studentName}`,
    `Bài kiểm tra: ${test.title}`,
    `Thời điểm: ${dateStr}`,
    `Điểm số: ${formatScoreVi(summary.score)} / 10 (Chính xác ${summary.accuracy}%)`,
    `Đúng: ${summary.correct} | Sai: ${summary.wrong} | Chưa nhớ: ${summary.forgot}`,
    `Thời gian làm bài: ${formatDuration(summary.durationSec)}`,
    `Chuỗi đúng dài nhất: ${summary.longestStreak} câu`
  ];
  if (summary.selfEvalCount > 0) {
    lines.push(`(Trong đó có ${summary.selfEvalCount} câu mở học sinh tự đánh giá đúng nghĩa)`);
  }
  lines.push('', 'Phân tích kỹ năng:');
  for (const sk of summary.skills) {
    lines.push(`- ${sk.label}: ${sk.correct}/${sk.total} (${sk.pct}%)`);
  }
  return lines.join('\n');
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadTeacherReport(attempt, test, summary, feedback) {
  const dateStr = new Date(attempt.finishedAt || Date.now()).toLocaleString('vi-VN');
  const rowsHtml = test.questions
    .map((q) => {
      const rec = attempt.records[q.id];
      let statusLabel = 'Chưa nhớ';
      let statusColor = '#b45309';
      if (rec?.status === 'correct') {
        statusLabel = rec.selfEvaluated ? 'Đúng (Tự đánh giá)' : 'Đúng';
        statusColor = '#15803d';
      } else if (rec?.status === 'wrong') {
        statusLabel = 'Sai';
        statusColor = '#dc2626';
      }
      const userAns = rec?.userAnswer ? escapeHtml(rec.userAnswer) : '<em>(Không trả lời)</em>';
      const promptClean = escapeHtml(q.prompt.replace(/\*\*/g, ''));
      return `<tr>
        <td style="text-align:center">${q.number}</td>
        <td>${promptClean}</td>
        <td>${userAns}</td>
        <td><strong>${escapeHtml(q.answer)}</strong></td>
        <td style="color:${statusColor};font-weight:700">${statusLabel}</td>
      </tr>`;
    })
    .join('\n');

  const skillsHtml = summary.skills
    .map(
      (sk) => `<li><strong>${escapeHtml(sk.label)}:</strong> ${sk.correct}/${sk.total} (${sk.pct}%)</li>`
    )
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<title>Kết quả ${escapeHtml(test.title)} – ${escapeHtml(attempt.studentName)}</title>
<style>
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; max-width: 860px; margin: 24px auto; padding: 0 16px; line-height: 1.5; }
  h1 { color: #1d4ed8; margin-bottom: 4px; }
  .meta { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px 18px; margin: 16px 0; }
  .score { font-size: 1.6rem; font-weight: 800; color: #1d4ed8; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 0.92rem; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #eff6ff; }
</style>
</head>
<body>
  <h1>Kết quả Vocabulary Challenge</h1>
  <p><strong>Học sinh:</strong> ${escapeHtml(attempt.studentName)} &nbsp;|&nbsp; <strong>Bài kiểm tra:</strong> ${escapeHtml(test.title)} &nbsp;|&nbsp; <strong>Ngày nộp:</strong> ${escapeHtml(dateStr)}</p>
  <div class="meta">
    <div class="score">Điểm: ${formatScoreVi(summary.score)} / 10 (Chính xác ${summary.accuracy}%)</div>
    <p>Đúng: <strong>${summary.correct}</strong> &nbsp;•&nbsp; Sai: <strong>${summary.wrong}</strong> &nbsp;•&nbsp; Chưa nhớ: <strong>${summary.forgot}</strong> &nbsp;•&nbsp; Thời gian: <strong>${formatDuration(summary.durationSec)}</strong> &nbsp;•&nbsp; Chuỗi đúng dài nhất: <strong>${summary.longestStreak}</strong></p>
    ${summary.selfEvalCount > 0 ? `<p style="color:#1d4ed8"><em>Lưu ý: Có ${summary.selfEvalCount} câu mở được học sinh tự đánh giá đúng nghĩa (được đánh dấu riêng trong bảng bên dưới).</em></p>` : ''}
    <p><strong>Nhận xét:</strong> ${escapeHtml(feedback.comment)}</p>
  </div>
  <h3>Phân tích theo kỹ năng</h3>
  <ul>${skillsHtml}</ul>
  <h3>Chi tiết bài làm</h3>
  <table>
    <thead>
      <tr>
        <th style="width:46px;text-align:center">Câu</th>
        <th>Đề bài</th>
        <th>Trả lời của học sinh</th>
        <th>Đáp án chuẩn</th>
        <th style="width:140px">Kết quả</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = attempt.studentName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'hoc-sinh';
  a.href = url;
  a.download = `ket-qua-${test.id}-${safeName}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
