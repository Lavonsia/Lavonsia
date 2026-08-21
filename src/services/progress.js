/**
 * Progress / gamification helpers.
 *
 * Pure functions only (no storage access), so both memoryStore and
 * supabaseStore can call `enrichProgress()` on the same shape of data
 * they already compute in getUserProgress(), without either backend
 * needing its own copy of this logic.
 */

const LEVELS = [
  { level: 1, title: "Pre-Clinical Student", minPoints: 0 },
  { level: 2, title: "Junior Clerk", minPoints: 100 },
  { level: 3, title: "Senior Clerk", minPoints: 250 },
  { level: 4, title: "Intern", minPoints: 500 },
  { level: 5, title: "Resident", minPoints: 900 },
  { level: 6, title: "Senior Resident", minPoints: 1400 },
  { level: 7, title: "Registrar", minPoints: 2000 },
  { level: 8, title: "Attending", minPoints: 2800 },
  { level: 9, title: "Consultant", minPoints: 3800 },
  { level: 10, title: "Master Clinician", minPoints: 5000 }
];

/**
 * Points for a single evaluated session:
 *  - up to 100 base points, scaled from the 0-100 score (score / 2, so a
 *    perfect session is worth 50 base points -- deliberately less than
 *    100 so points accumulate gradually across many cases rather than
 *    maxing out level 10 after two sessions)
 *  - +15 bonus for a correct final diagnosis
 *  - +2 per red flag actively addressed (redFlagsAddressed), capped at 10
 *  - -1 per red flag missed (redFlagsMissed), capped at -10, floor 0 overall
 */
function pointsForSession(evaluation) {
  if (!evaluation) return 0;

  const score = Number.isFinite(evaluation.score) ? evaluation.score : 0;
  let points = Math.round(score / 2);

  if (evaluation.diagnosisCorrect) points += 15;

  const addressed = Array.isArray(evaluation.redFlagsAddressed) ? evaluation.redFlagsAddressed.length : 0;
  points += Math.min(addressed * 2, 10);

  const missed = Array.isArray(evaluation.redFlagsMissed) ? evaluation.redFlagsMissed.length : 0;
  points -= Math.min(missed, 10);

  return Math.max(points, 0);
}

function levelForPoints(totalPoints) {
  let current = LEVELS[0];
  for (const entry of LEVELS) {
    if (totalPoints >= entry.minPoints) {
      current = entry;
    } else {
      break;
    }
  }

  const currentIndex = LEVELS.findIndex((l) => l.level === current.level);
  const next = LEVELS[currentIndex + 1] || null;

  return {
    level: current.level,
    levelTitle: current.title,
    totalPoints,
    pointsIntoLevel: totalPoints - current.minPoints,
    pointsToNextLevel: next ? next.minPoints - totalPoints : 0,
    nextLevelTitle: next ? next.title : null,
    progressToNextLevelPct: next
      ? Math.round(
          ((totalPoints - current.minPoints) / (next.minPoints - current.minPoints)) * 100
        )
      : 100
  };
}

/**
 * Tally recurring items across all evaluated sessions to surface the
 * learner's most consistent strengths and the most consistent gaps.
 * `weaknessSources` pulls from both `improvements` (explicit "areas for
 * improvement" text from the evaluator) and `redFlagsMissed` (specific
 * clinical red flags the learner did not act on), since either is a
 * legitimate "weakness" signal.
 */
function topFrequencyItems(items, limit = 5) {
  const counts = new Map();
  for (const raw of items) {
    if (!raw || typeof raw !== "string") continue;
    const key = raw.trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([text, count]) => ({ text, count }));
}

function aggregateStrengthsAndWeaknesses(evaluatedSessions) {
  const strengthItems = [];
  const weaknessItems = [];
  const mistakePatterns = [];

  for (const session of evaluatedSessions) {
    const evaluation = session.lastEvaluation;
    if (!evaluation) continue;

    if (Array.isArray(evaluation.strengths)) strengthItems.push(...evaluation.strengths);
    if (Array.isArray(evaluation.improvements)) weaknessItems.push(...evaluation.improvements);
    if (Array.isArray(evaluation.redFlagsMissed)) {
      weaknessItems.push(...evaluation.redFlagsMissed);
      mistakePatterns.push(
        ...evaluation.redFlagsMissed.map((flag) => ({
          sessionId: session.id,
          caseId: session.caseId,
          mistake: `Missed red flag: ${flag}`,
          correction: `Next time, actively ask about / act on "${flag}" before finalizing a diagnosis for this presentation.`
        }))
      );
    }
    if (Array.isArray(evaluation.expectedQuestionsMissed)) {
      mistakePatterns.push(
        ...evaluation.expectedQuestionsMissed.map((q) => ({
          sessionId: session.id,
          caseId: session.caseId,
          mistake: `Did not ask: ${q}`,
          correction: `Add "${q}" to your standard history-taking checklist for similar presentations.`
        }))
      );
    }
    if (evaluation.diagnosisCorrect === false && evaluation.likelyDiagnosis) {
      mistakePatterns.push({
        sessionId: session.id,
        caseId: session.caseId,
        mistake: `Diagnosis "${evaluation.diagnosisSubmitted || "submitted"}" was incorrect.`,
        correction: `The expected diagnosis was "${evaluation.likelyDiagnosis}". Review the differentiating features raised in this case's feedback.`
      });
    }
  }

  return {
    strengths: topFrequencyItems(strengthItems),
    weaknesses: topFrequencyItems(weaknessItems),
    mistakePatterns: mistakePatterns.slice(-20).reverse() // most recent first, capped
  };
}

/**
 * Enrich an already-computed base progress object (as returned by
 * memoryStore/supabaseStore's getUserProgress) with points, level, and
 * strengths/weaknesses/mistake-pattern aggregation. `evaluatedSessions`
 * must be the full session records (with `.lastEvaluation`, `.id`,
 * `.caseId`) for the user, in the same order used to build
 * `baseProgress.scoreHistory`.
 */
function enrichProgress(baseProgress, evaluatedSessions) {
  const totalPoints = evaluatedSessions.reduce(
    (sum, session) => sum + pointsForSession(session.lastEvaluation),
    0
  );

  const levelInfo = levelForPoints(totalPoints);
  const { strengths, weaknesses, mistakePatterns } = aggregateStrengthsAndWeaknesses(evaluatedSessions);

  return {
    ...baseProgress,
    gamification: {
      ...levelInfo,
      pointsBySession: evaluatedSessions.map((session) => ({
        sessionId: session.id,
        caseId: session.caseId,
        points: pointsForSession(session.lastEvaluation)
      }))
    },
    strengths,
    weaknesses,
    mistakePatterns
  };
}

module.exports = {
  LEVELS,
  pointsForSession,
  levelForPoints,
  aggregateStrengthsAndWeaknesses,
  enrichProgress
};
