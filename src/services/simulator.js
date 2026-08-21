/**
 * Lavonsia Medical Patient Simulator
 * ==================================
 *
 * Provider-independent simulator logic.
 *
 * Responsibilities:
 * - Simulate patient conversations
 * - Build prompts for external LLM providers
 * - Evaluate learner submissions
 * - Build session summaries
 * - Expose ECG/image information attached to a case
 *
 * NOTE:
 * ECG images are NOT stored inside this file.
 * They should live inside your dataset/assets directory and be
 * referenced by case-study metadata.
 */

const { buildGuidanceBlock } = require("./rag");

/* ============================================================
 * Utility Functions
 * ========================================================== */

function normalizeText(value) {
  return typeof value === "string"
    ? value.trim().toLowerCase()
    : "";
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function safeString(value, fallback = "") {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : fallback;
}

/* ============================================================
 * ECG / Medical Image Helpers
 * ========================================================== */

/**
 * Return ECG/image information attached to a case.
 *
 * Example case:
 *
 * {
 *   name: "Chest Pain Case",
 *   ecg: {
 *     image: "/dataset/ecg/mi_001.png",
 *     label: "Acute Myocardial Infarction"
 *   }
 * }
 *
 * Or:
 *
 * {
 *   images: [
 *     {
 *       type: "ecg",
 *       path: "/dataset/ecg/mi_001.png",
 *       caption: "12-lead ECG"
 *     }
 *   ]
 * }
 */
function getCaseImages(caseStudy) {
  if (!caseStudy || typeof caseStudy !== "object") {
    return [];
  }

  const images = [];

  /*
   * New format:
   *
   * images: [...]
   */
  if (Array.isArray(caseStudy.images)) {
    images.push(
      ...caseStudy.images
        .filter((image) => image && typeof image === "object")
        .map((image) => ({
          type: image.type || "medical-image",
          path: image.path || image.url || "",
          url: image.url || image.path || "",
          caption: image.caption || "",
          label: image.label || ""
        }))
        .filter((image) => image.path || image.url)
    );
  }

  /*
   * ECG-specific format.
   */
  if (caseStudy.ecg && typeof caseStudy.ecg === "object") {
    const ecgPath =
      caseStudy.ecg.path ||
      caseStudy.ecg.image ||
      caseStudy.ecg.url;

    if (ecgPath) {
      images.push({
        type: "ecg",
        path: ecgPath,
        url: caseStudy.ecg.url || ecgPath,
        caption:
          caseStudy.ecg.caption ||
          "Electrocardiogram (ECG)",
        label: caseStudy.ecg.label || ""
      });
    }
  }

  /*
   * Legacy/simple format:
   *
   * ecgImage: "/dataset/ecg/example.png"
   */
  if (
    typeof caseStudy.ecgImage === "string" &&
    caseStudy.ecgImage.trim()
  ) {
    images.push({
      type: "ecg",
      path: caseStudy.ecgImage,
      url: caseStudy.ecgImage,
      caption: "Electrocardiogram (ECG)",
      label: ""
    });
  }

  /*
   * Remove duplicates.
   */
  const seen = new Set();

  return images.filter((image) => {
    const key = `${image.type}:${image.path || image.url}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

/**
 * Return only ECG images associated with a case.
 */
function getECGImages(caseStudy) {
  return getCaseImages(caseStudy).filter(
    (image) => normalizeText(image.type) === "ecg"
  );
}

/**
 * Build frontend-safe case media information.
 */
function buildCaseMedia(caseStudy) {
  const images = getCaseImages(caseStudy);

  return {
    hasImages: images.length > 0,
    hasECG: images.some(
      (image) => normalizeText(image.type) === "ecg"
    ),
    images,
    ecgImages: images.filter(
      (image) => normalizeText(image.type) === "ecg"
    )
  };
}

/* ============================================================
 * Local Patient Fallback
 * ========================================================== */

/**
 * Local scripted patient fallback.
 *
 * Used when:
 * - no external AI provider is configured
 * - external provider fails
 * - simulator is running in offline/demo mode
 */
function buildPatientReply(caseStudy, messages, question) {
  const normalized = normalizeText(question);

  const scriptedAnswers = Array.isArray(
    caseStudy?.scriptedAnswers
  )
    ? caseStudy.scriptedAnswers
    : [];

  const matched = scriptedAnswers.find(
    (item) =>
      Array.isArray(item?.match) &&
      item.match.some((token) =>
        normalized.includes(normalizeText(token))
      )
  );

  if (
    matched &&
    typeof matched.answer === "string" &&
    matched.answer.trim()
  ) {
    return matched.answer.trim();
  }

  const fallbackResponses = Array.isArray(
    caseStudy?.fallbackResponses
  )
    ? caseStudy.fallbackResponses
    : [
        "I'm not sure what else to tell you, doctor.",
        "Could you ask me something more specific?",
        "I've told you everything I can think of."
      ];

  if (fallbackResponses.length === 0) {
    return "I'm not sure what else to tell you, doctor.";
  }

  const learnerTurns = safeArray(messages).filter(
    (entry) => entry?.role === "user"
  ).length;

  return (
    fallbackResponses[
      learnerTurns % fallbackResponses.length
    ] || fallbackResponses[0]
  );
}

/* ============================================================
 * Patient Prompt
 * ========================================================== */

/**
 * Build the provider-independent prompt used by all LLM providers.
 *
 * Supported providers can include:
 * - Gemini
 * - Groq
 * - NVIDIA NIM
 * - OpenAI-compatible APIs
 * - Ollama/local models
 */
function buildPatientPrompt(
  caseStudy,
  messages,
  latestQuestion
) {
  const conversation = safeArray(messages)
    .slice(-20)
    .map(
      (entry) =>
        `${
          entry?.role === "assistant"
            ? "Patient"
            : "Doctor"
        }: ${safeString(entry?.text)}`
    )
    .join("\n");

  const systemInstruction = [
    "You are simulating a virtual patient for medical education.",

    "Stay in character as the patient at all times.",

    "Do not act like a doctor, evaluator, or narrator.",

    "Do not reveal the diagnosis unless the patient would realistically know it.",

    "",

    "RULE #1 — HIGHEST PRIORITY — GREETINGS:",

    "If the doctor's message is a greeting such as 'hi', 'hello', 'hey', 'good morning', 'good afternoon', 'how are you', 'assalam alaikum', or another casual greeting, respond with a greeting FIRST.",

    "Never respond to a simple greeting by immediately giving medical symptoms.",

    "Always greet the doctor naturally before continuing.",

    "",

    "RULE #2 — CONVERSATION STYLE:",

    "- Do not volunteer detailed medical information unless the doctor asks about it.",
    "- Wait for specific medical questions before providing clinical details.",
    "- Keep answers concise, natural, and realistic.",
    "- Match the patient's personality.",
    "- If asked something outside the case, respond as an uncertain patient instead of inventing clinical data.",
    "- Keep responses to 1-3 sentences maximum.",

    "",

    "RULE #3 — CLINICAL CONSISTENCY:",

    "- Use only information contained in the patient profile and conversation.",
    "- Do not invent laboratory results, diagnoses, medications, procedures, or medical history.",
    "- If information is unknown, say that you do not know or do not remember.",
    "- Do not suddenly change symptoms, age, history, or personality.",
    "- Do not provide professional medical advice as if you were the doctor.",

    "",

    "Reply with only what the patient would say."
  ].join("\n");

  const keyFacts = safeArray(caseStudy?.keyFacts)
    .map(
      (fact) =>
        `${fact?.label || "Info"}: ${
          fact?.value || "N/A"
        }`
    )
    .join("; ") || "None provided";

  const prompt = [
    `[CRITICAL INSTRUCTION: You are the PATIENT (${caseStudy?.name || "Patient"}). You are NOT the doctor. You are answering the doctor's questions. Respond ONLY with what the patient says. Do not include quotes or narrator text.]`,

    "--- Patient Profile ---",

    `Name: ${caseStudy?.name || "Unknown"}`,

    `Age: ${caseStudy?.age || "Unknown"}`,

    `Gender: ${caseStudy?.gender || "Unknown"}`,

    `Occupation/Role: ${
      caseStudy?.role || "Patient"
    }`,

    `Personality: ${
      caseStudy?.personality || "Neutral"
    }`,

    `Chief complaint: ${
      caseStudy?.complaint || "Not provided"
    }`,

    `Summary: ${
      caseStudy?.summary || "Not provided"
    }`,

    `Vitals: ${
      caseStudy?.vitals || "Not provided"
    }`,

    `History snapshot: ${
      caseStudy?.history || "Not provided"
    }`,

    `Key facts: ${keyFacts}`,

    "-----------------------",

    "Recent conversation:",

    conversation || "No prior conversation.",

    "",

    `Doctor: ${safeString(
      latestQuestion,
      "No question provided."
    )}`,

    `Patient (${caseStudy?.name || "Patient"}):`
  ].join("\n");

  return {
    systemInstruction,
    prompt
  };
}

/* ============================================================
 * Clinical Evaluation Prompt
 * ========================================================== */

function buildEvaluationPrompt(
  caseStudy,
  messages,
  diagnosis,
  reasoning
) {
  const conversation = safeArray(messages)
    .map(
      (entry) =>
        `${
          entry?.role === "assistant"
            ? "Patient"
            : "Doctor"
        }: ${safeString(entry?.text)}`
    )
    .join("\n");

  return [
    "You are an educational clinical skills evaluator for a virtual patient simulator.",

    "Evaluate the learner's history-taking, clinical reasoning, communication, and provisional diagnosis.",

    "This is training feedback only, not real medical advice.",

    "Be concise, fair, evidence-based, and rubric-based.",

    "",

    "Return ONLY valid JSON.",

    "Do not use Markdown.",

    "Do not add explanations outside the JSON.",

    "",

    "The JSON must contain exactly these keys:",

    "score, diagnosisCorrect, strengths, improvements, expectedLearningFocus, feedbackSummary, likelyDiagnosis, differentialDiagnoses, redFlagsAddressed, redFlagsMissed, expectedQuestionsCovered, expectedQuestionsMissed, recommendedTests, communicationGoals, communicationObservations",

    "",

    "Output rules:",

    "- score must be an integer from 0 to 100.",
    "- diagnosisCorrect must be true or false.",
    "- strengths must be an array of short strings.",
    "- improvements must be an array of short strings.",
    "- expectedLearningFocus must be an array of short strings.",
    "- feedbackSummary must be a short paragraph.",
    "- likelyDiagnosis must be a short string.",
    "- differentialDiagnoses must be an array of short strings.",
    "- redFlagsAddressed must be an array of short strings.",
    "- redFlagsMissed must be an array of short strings.",
    "- expectedQuestionsCovered must be an array of short strings.",
    "- expectedQuestionsMissed must be an array of short strings.",
    "- recommendedTests must be an array of short strings.",
    "- communicationGoals must be an array of short strings.",
    "- communicationObservations must be an array of short strings.",

    "- Do not reward a diagnosis simply because it sounds medically plausible; compare it with the expected diagnosis and evidence in the case.",

    "- Do not claim that a question was asked unless the transcript supports it.",

    "- Do not claim that a red flag was addressed unless the transcript or reasoning supports it.",

    "",

    `Case: ${caseStudy?.name || "Unknown"} - ${
      caseStudy?.complaint || "Unknown complaint"
    }`,

    `Specialty: ${
      caseStudy?.specialty || "Unknown"
    }`,

    `Summary: ${
      caseStudy?.summary || "Not provided"
    }`,

    `Vitals: ${
      caseStudy?.vitals || "Not provided"
    }`,

    `History snapshot: ${
      caseStudy?.history || "Not provided"
    }`,

    `Expected likely diagnoses: ${safeArray(
      caseStudy?.expectedDiagnosis
    ).join(", ")}`,

    `Differential diagnoses: ${safeArray(
      caseStudy?.differentialDiagnoses
    ).join(", ")}`,

    `Red flags: ${safeArray(
      caseStudy?.redFlags
    ).join(", ")}`,

    `Expected questions: ${safeArray(
      caseStudy?.expectedQuestions
    ).join(", ")}`,

    `Recommended tests: ${safeArray(
      caseStudy?.recommendedTests
    ).join(", ")}`,

    `Communication goals: ${safeArray(
      caseStudy?.communicationGoals
    ).join(", ")}`,

    `Learning focus: ${safeArray(
      caseStudy?.evaluationFocus
    ).join(", ")}`,

    "",

    buildGuidanceBlock(
      [
        caseStudy?.complaint,
        safeArray(caseStudy?.expectedDiagnosis).join(" "),
        safeArray(caseStudy?.differentialDiagnoses).join(" "),
        safeArray(caseStudy?.redFlags).join(" ")
      ].filter(Boolean).join(" "),
      3
    ),

    "",

    "Conversation transcript:",

    conversation || "No conversation.",

    "",

    `Learner diagnosis: ${
      safeString(diagnosis, "Not provided")
    }`,

    `Learner reasoning: ${
      safeString(reasoning, "Not provided")
    }`,

    "",

    "Return only JSON."
  ].join("\n");
}

/* ============================================================
 * Deterministic Local Evaluation
 * ========================================================== */

function evaluateSubmission({
  caseStudy,
  messages,
  diagnosis,
  reasoning
}) {
  const normalizedDiagnosis =
    normalizeText(diagnosis);

  const normalizedReasoning =
    normalizeText(reasoning);

  const askedQuestions = safeArray(messages)
    .filter((entry) => entry?.role === "user")
    .map((entry) => normalizeText(entry?.text));

  const keywords = safeArray(caseStudy?.keywords);

  const askedCoverage = keywords.filter(
    (keyword) =>
      askedQuestions.some((question) =>
        question.includes(normalizeText(keyword))
      )
  );

  let score = 0;

  const expectedDiagnoses = safeArray(
    caseStudy?.expectedDiagnosis
  );

  const diagnosisCorrect = expectedDiagnoses.some(
    (expected) =>
      normalizedDiagnosis.includes(
        normalizeText(expected)
      )
  );

  if (diagnosisCorrect) {
    score += 45;
  }

  const coverageScore = Math.min(
    30,
    askedCoverage.length * 5
  );

  score += coverageScore;

  const reasoningHits = expectedDiagnoses.filter(
    (expected) => {
      const firstWord = normalizeText(expected)
        .split(/\s+/)
        .filter(Boolean)[0];

      return (
        firstWord &&
        normalizedReasoning.includes(firstWord)
      );
    }
  );

  if (normalizedReasoning.length > 40) {
    score += 15;
  }

  score += Math.min(
    10,
    reasoningHits.length * 5
  );

  score = Math.min(100, score);

  const strengths = [];
  const improvements = [];

  const expectedQuestions = safeArray(
    caseStudy?.expectedQuestions
  );

  const coveredExpectedQuestions =
    expectedQuestions.filter((question) => {
      const anchorWords = normalizeText(question)
        .split(/\s+/)
        .filter((word) => word.length > 4)
        .slice(0, 3);

      return anchorWords.some((word) =>
        askedQuestions.some((askedQuestion) =>
          askedQuestion.includes(word)
        )
      );
    });

  const missedExpectedQuestions =
    expectedQuestions.filter(
      (question) =>
        !coveredExpectedQuestions.includes(question)
    );

  const redFlags = safeArray(
    caseStudy?.redFlags
  );

  const redFlagsAddressed = redFlags.filter(
    (flag) => {
      const flagKeywords = normalizeText(flag)
        .split(/\s+/)
        .filter((word) => word.length > 4);

      return flagKeywords.some(
        (word) =>
          askedQuestions.some((question) =>
            question.includes(word)
          ) ||
          normalizedReasoning.includes(word)
      );
    }
  );

  const redFlagsMissed = redFlags.filter(
    (flag) =>
      !redFlagsAddressed.includes(flag)
  );

  const communicationObservations = [];

  if (diagnosisCorrect) {
    strengths.push(
      "Your provisional diagnosis matches the most likely clinical picture."
    );
  } else {
    improvements.push(
      `The likely diagnosis is closer to ${
        expectedDiagnoses[0] ||
        "the expected diagnosis"
      }.`
    );
  }

  if (coverageScore >= 20) {
    strengths.push(
      "You asked a broad enough set of history questions to uncover key clues."
    );
  } else {
    improvements.push(
      "Ask more targeted questions about timing, risk factors, and associated symptoms."
    );
  }

  if (normalizedReasoning.length > 40) {
    strengths.push(
      "You documented your reasoning instead of only naming a diagnosis."
    );
  } else {
    improvements.push(
      "Expand your reasoning to connect symptoms and risk factors to the diagnosis."
    );
  }

  if (coveredExpectedQuestions.length >= 3) {
    strengths.push(
      "You covered several of the most clinically relevant history questions."
    );
  } else {
    improvements.push(
      "Cover more of the key history domains expected for this presentation."
    );
  }

  if (
    normalizedReasoning.includes("worried") ||
    normalizedReasoning.includes("reassur") ||
    normalizedReasoning.includes("explain")
  ) {
    communicationObservations.push(
      "Your reasoning suggests some attention to patient-centered communication."
    );
  } else {
    communicationObservations.push(
      "Add explicit patient communication and explanation points to strengthen bedside performance."
    );
  }

  // Explicit mistakes/corrections pairing (separate from the more
  // general "improvements" list above): each entry names a concrete
  // thing the learner missed and what to do differently next time, so
  // the frontend can render a "Mistakes & Corrections" section rather
  // than just prose.
  const mistakes = [];

  if (!diagnosisCorrect) {
    mistakes.push({
      mistake: `Submitted diagnosis "${safeString(diagnosis, "(none provided)")}" does not match the expected diagnosis.`,
      correction: `Reconsider the case against "${expectedDiagnoses[0] || "the expected diagnosis"}" — review which history findings pointed there and which findings you may have under-weighted.`
    });
  }

  for (const flag of redFlagsMissed) {
    mistakes.push({
      mistake: `Did not address the red flag: "${flag}".`,
      correction: `Ask directly about "${flag}" (or examine for it) before finalizing a diagnosis in similar presentations — this is a safety-relevant finding for this case.`
    });
  }

  for (const question of missedExpectedQuestions) {
    mistakes.push({
      mistake: `Did not ask: "${question}"`,
      correction: `Add this to your standard history checklist for this type of presentation.`
    });
  }

  return {
    score,
    diagnosisCorrect,

    mistakes,

    askedCoverage,

    strengths,

    improvements,

    expectedLearningFocus:
      safeArray(caseStudy?.evaluationFocus),

    feedbackSummary:
      diagnosisCorrect
        ? "The learner identified the expected diagnosis and demonstrated some relevant clinical reasoning."
        : "The learner needs to strengthen diagnostic reasoning and connect the history more directly to the expected clinical picture.",

    likelyDiagnosis:
      expectedDiagnoses[0] || "Unknown",

    differentialDiagnoses:
      safeArray(caseStudy?.differentialDiagnoses),

    redFlagsAddressed,

    redFlagsMissed,

    expectedQuestionsCovered:
      coveredExpectedQuestions,

    expectedQuestionsMissed:
      missedExpectedQuestions,

    recommendedTests:
      safeArray(caseStudy?.recommendedTests),

    communicationGoals:
      safeArray(caseStudy?.communicationGoals),

    communicationObservations
  };
}

/* ============================================================
 * Session Summary
 * ========================================================== */

function buildSessionSummary(
  session,
  caseStudy
) {
  const sessionMessages = safeArray(
    session?.messages
  );

  const learnerQuestions = sessionMessages.filter(
    (entry) => entry?.role === "user"
  ).length;

  return {
    learnerQuestions,

    caseName:
      caseStudy?.name || "Unknown Case",

    caseSpecialty:
      caseStudy?.specialty || "Unknown",

    lastEvaluationScore:
      session?.lastEvaluation
        ? session.lastEvaluation.score
        : null,

    media: buildCaseMedia(caseStudy)
  };
}

/* ============================================================
 * Public API
 * ========================================================== */

module.exports = {
  normalizeText,

  buildPatientReply,

  buildPatientPrompt,

  buildEvaluationPrompt,

  evaluateSubmission,

  buildSessionSummary,

  getCaseImages,

  getECGImages,

  buildCaseMedia
};