# Lavonsia — UX Review + Revised Design Spec

## 1. Judging the original document

**Motive:** clear and good. Lavonsia is solving a real, well-documented problem — clinical simulation is proven to work (RCTs show virtual patient training performs comparably to mannequin-based training for reasoning/management tasks) but traditional simulation is expensive, low-throughput, and hard to access. An LLM-powered, browser-based virtual patient removes the scheduling/facility/actor cost that legacy platforms (Oxford Medical Simulation, i-Human, DxR) still carry. That's a legitimate wedge.

**What the document gets right:**
- The core loop (pick case → interview → diagnose → get scored feedback → report) mirrors the flow used by every credible virtual-patient tool in this space.
- Naming the emotional hook (fear of freezing up with a real patient) is the correct framing — existing platforms sell "confidence and competence," not just knowledge testing.
- Calling out AI-provider transparency (which model answered) is a nice, unusual trust signal — most competitors hide their AI stack entirely.

**What's missing or premature:**
1. **It skips straight to hex codes before establishing what "trustworthy" means for *this* audience.** A landing page and a clinical simulator have different jobs and, based on healthcare UX research, often need different visual registers.
2. **No facilitator/faculty view is fully specified**, even though "faculty as a teaching tool" is listed as a user type. Assigning cases, seeing cohort performance, and reviewing individual transcripts is a distinct workflow, not a checkbox on the student dashboard.
3. **No handling of ambiguity, uncertainty, or model failure.** Real virtual-patient research explicitly evaluates whether the AI patient stays in character, whether it leaks the diagnosis, and how feedback quality is rated — none of that shows up as a UI state (patient going off-script, AI feedback disagreement/override, low-confidence scoring).
4. **No privacy/compliance signaling**, even lightweight. Institutional buyers (the actual paying customer per OMS's own positioning: "SSO, LMS integration, ISO 27001") will ask about data handling before they ask about glow effects. This doesn't need a legal page, but the *trust signals* on the marketing site need it.
5. **"Instant feedback, no spinners >1s" conflicts with an LLM-generated rubric** — real scoring, especially anything citing missed red flags, takes a few seconds. The spec should design *for* latency, not around a promise it can't keep.
6. **Score-only failure mode.** Nothing in the eval page tells a struggling student *why* their reasoning failed pedagogically (e.g., anchoring bias, premature closure) — this is standard clinical-education vocabulary and the biggest opportunity to differentiate from "quiz app that happens to use chat."

---

## 2. The color/mode question — the one decision I'd actually push back on

The brief specifies a fully dark, glassmorphic, neon-teal/purple UI throughout, including the simulator and dashboard. Worth pressure-testing this, because the research cuts against it for exactly this product category:

- Healthcare UX guidance is consistent: **light, open palettes read as trust, clarity, and professionalism**; dark UIs read as "modern consumer app" — great for a gaming or fintech landing page, riskier for a tool that needs to be licensed by a med school's clinical skills office.
- Clinical software specifically calls out **variable real-world lighting** (bright classroom, dim dorm room, glare on an iPad) as the thing that breaks dark UIs first — low contrast in bright light is a recurring complaint in clinical app UX audits.
- Dark mode is also flagged industry-wide for weaker **numeric/data legibility** and harder-to-hit WCAG contrast — a problem for a product whose entire second half (vitals, labs, ECG readouts, scores) *is* numeric data.
- None of this means "kill the dark theme" — the marketing site benefits from exactly the mood the brief describes (an ECG line animating on a navy hero *is* a good hook). It means: **don't force the same skin onto the simulator and dashboard**, where a student is reading vitals and lab values under a time-boxed diagnostic task and light-mode-first legibility matters more than mood.

**Recommendation:** split the visual system into two registers instead of one:
- **Marketing register** (landing, auth): dark navy + glow, exactly as briefed. This is where "flight simulator for doctors" energy belongs.
- **Clinical register** (simulator, dashboard, evaluation): light-first, high-contrast, with the navy/teal/purple demoted to *accent* usage (badges, chart lines, active states) rather than full-surface color. Ship dark mode here too, but as an explicit toggle, not the default — matches how clinical software vendors actually ship it (light and dark modes as baseline, contrast validated in both, not one imposed).

This single change does more for "feels like a product a medical school would license" than any amount of glassmorphism.

---

## 3. Revised design system

| Token | Marketing register | Clinical register (default) |
|---|---|---|
| Background | `#0a0e1a`, `#0f1629` (navy, gradient) | `#f7f9fc` base, `#ffffff` cards |
| Primary accent | `#00d4ff` electric teal | `#0f8a9e` (desaturated teal, AA-contrast on white) |
| Secondary accent | `#6b4fff` / `#9b72ff` purple | `#5b47c9` (darkened for contrast) |
| Alert / red flag | — | `#c2410c` (amber-red, not pure red — colorblind-safe pairing with icon, not color alone) |
| Success | — | `#0f9d58` |
| Text | white / `#c9d4e8` | `#111827` primary, `#4b5563` secondary |
| Typography | Outfit (display), Inter (body) | Inter only — clinical screens should not vary typeface; readability > personality |
| Surface style | Glassmorphism, glow | Flat cards, 1px hairline borders, soft shadow — glass effects reserved for marketing only (frosted panels over dense clinical data reduce legibility) |

Dark mode for the clinical register exists as a **toggle**, using the marketing register's dark values but with all text/data contrast re-validated — not the same file recolored.

---

## 4. Page-by-page revisions

### 4.1 Landing Page (`/`) — mostly keep, tighten the trust layer
Keep the hero, ECG animation, 3-step visual, specialty cards. Add, because institutional buyers evaluate this before students do:
- A compact **"Built for education, not diagnosis"** disclaimer strip — this product should never be mistaken for patient-facing medical advice software; stating that plainly is a trust signal, not a legal afterthought.
- A **"How we handle your data"** one-liner near the footer/CTA (no transcripts sold, session data scoped to institution) — mirrors what OMS and similar vendors lead with (SSO, LMS integration, compliance) even before pricing.
- Swap generic "Smart AI" feature copy for something concrete: *"Every response is generated live and graded against a clinical rubric — not a scripted branching tree."* This is the actual differentiator versus older branching-logic VP tools (DxR, older i-Human builds) and should be said plainly.

### 4.2 Auth (`/login`, `/signup`)
Keep as specified — dark gradient, centered card, minimal fields. One addition: **institution email domain detection** on signup (auto-suggests "Join Johns Hopkins School of Medicine" if `@jhmi.edu`) — this is a small touch that makes the product feel like it understands cohort/institutional structure rather than being a generic SaaS signup.

### 4.3 Dashboard (`/dashboard`) — add the faculty branch
Student view: keep sidebar, stats cards, score chart, recent sessions, quick-start filters, as specified — but move this to the **light clinical register**.

Add a **role-aware second mode**: if the logged-in user is faculty, the same URL renders:
- Cohort view instead of personal stats (average score by case, students flagged as struggling on specific red flags)
- "Assign case" action, with due date and required specialty
- Ability to open any student's transcript + eval page in read-only review mode, with space for a faculty comment

This isn't a new page, just a state of the existing one — but it needs to exist in the spec, because "faculty as a teaching tool" was a stated user and currently has no actual surface.

### 4.4 Simulator (`/simulator`) — the highest-stakes screen, needs the most rework
Keep the three-panel layout (vitals/demographics left, chat center, reports right) — it's the correct mental model and matches how real virtual-patient tools structure the screen.

Changes:
- **Progressive disclosure needs a mechanism, not just a principle.** Specify it: vitals and demographics are visible immediately (a real doctor sees this on walking in); labs, imaging, and the "differential diagnosis hints" panel start **collapsed/locked** and unlock only after the student asks a relevant question or explicitly orders a test. This turns "progressive disclosure" from a design value into an actual interaction rule, and it's pedagogically correct — ordering an unindicated test should cost the student something (time, or a scoring ding), not be free browsing.
- **Design the loading state, don't promise it away.** Replace "no spinners >1s" with: typing indicator appears within 300ms; if generation takes longer, show a subtle "thinking" state styled as the patient (not a generic spinner) up to ~4-6s, which is realistic for an LLM call with reasoning. Speed of *feedback that something is happening* matters more than raw latency.
- **Add an off-script/safety state.** If the AI patient breaks character, states something clinically wrong as narrative fact, or the student tries to jailbreak it, there should be a quiet recovery affordance (a small "restart this response" control) rather than the transcript silently containing a broken exchange that gets graded.
- **Session timer becomes optional per case type**, not universal — OSCE-prep sessions want a timer (mirrors real exam pressure); low-stakes practice mode shouldn't punish a first-time user with a countdown while they're still learning the interface.
- Keep the AI-provider badge — genuinely good idea, uncommon in this space, and cheap to build trust with.

### 4.5 Evaluation Page (`/evaluate`)
Keep score circle, correct/incorrect badge, strengths/improvements chips, red flags addressed/missed, questions covered/missed, recommended tests, "Download Report," "Try Another Case."

Add the piece that's currently missing — **reasoning-pattern feedback**, using actual clinical-education vocabulary instead of only a score:
- A short tag when detected: *"Possible premature closure"* (locked onto first diagnosis too early), *"Anchoring on initial symptom"*, *"Thorough differential"* (positive). This is standard clinical reasoning terminology and is the difference between "you got a 72" and something a student can act on.
- A **facilitator comment thread** slot on the same page (empty for self-directed use, populated when a faculty member reviews it) — ties directly into the faculty dashboard addition above.
- Explicit **model-confidence disclosure** on the score: a small note like "scored against a 12-point rubric for this case" rather than presenting the number as an unquestionable verdict — LLM-graded feedback should read as rigorous, not oracular.

---

## 5. Revised key UX principles

Replacing the original five with versions that hold up under the above:

1. **Perceived speed over raw speed** — instant acknowledgment (typing indicator, skeleton states) beats a false promise of sub-1s AI responses.
2. **AI transparency, both ways** — show which model responded *and* be honest when the AI patient or grader is uncertain, rather than presenting every output as ground truth.
3. **Progressive disclosure as a graded mechanic**, not just a visual pattern — unlocking labs/hints should have a pedagogical cost, mirroring real clinical decision-making.
4. **Two visual registers, one system** — dark/glow for the marketing surface where mood sells the product; light-first, high-contrast for the clinical surface where a student is reading vitals and diagnosing under time pressure.
5. **Mobile/tablet-aware, faculty-aware** — the simulator must work one-handed on an iPad; the dashboard must work for both a solo student and an instructor managing a cohort, as the same component in different states.

---

## 6. Summary of what changed and why

| Original | Revised | Why |
|---|---|---|
| Single dark glassmorphic theme everywhere | Dark/glow for marketing, light-first for clinical screens (toggleable dark mode) | Healthcare UX research ties light, high-contrast UI to trust/legibility; dark UI is a mood tool for the sales pitch, not the diagnostic task |
| "No spinners >1s" | Designed thinking/typing states, budget realistic LLM latency | LLM-generated grading/dialogue genuinely takes a few seconds; design for it instead of over-promising |
| Faculty mentioned as a user, no faculty surface | Role-aware dashboard branch + facilitator comments on eval page | "Faculty as teaching tool" needs an actual workflow, not just a label |
| Score + chips only on eval | Add reasoning-pattern tags (anchoring, premature closure) + confidence framing | Turns feedback into clinical-education language, not just a quiz grade |
| Progressive disclosure as a stated principle | Concrete lock/unlock mechanic tied to student actions | Makes it a real interaction and a teaching tool, not just a UI ideal |
| No trust/privacy signal on landing | Compact "education, not diagnosis" + data-handling line | Institutional buyers evaluate compliance posture before pricing |
