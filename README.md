# ClassRoom Buddy

**A Class 10 student photographs their maths attempt. Buddy finds the exact line where their thinking slipped, and helps them fix it themselves.**

- 🔗 Live demo: _add deployed link_
- 🎬 Demo video (< 5 min): _add link_
- Built for the Seekho take-home assignment, December 2026.

---

## 1. What problem am I actually solving?

The brief says *"help the student understand **where their thinking broke down**"*. It does not say "solve the question".

Every popular tool (Photomath, Gauth, ChatGPT) reads the **question** and throws away the student's **attempt**. But the attempt is the most valuable input we have: a wrong line on the page shows *how the student thinks*. So the unit of work here is the student's own working, line by line.

A wrong line can come from three very different places, and each needs a different response:

| Kind of break | In plain words | Example | What Buddy does |
|---|---|---|---|
| **Slip** | "I know this, I was careless" | `12 ÷ 4 = 4` | Point at the line and let them fix it. Nothing more. |
| **Bug** | "I'm following a rule, but the rule is wrong" | `(x+3)² = x² + 9` | Make **their own rule** fail on small numbers: `(1+2)² = 9`, but `1² + 2² = 5` |
| **Gap** | "I never learned this bit" | can't read roots from `(x−2)(x−3) = 0` | Step back to the prerequisite, then return |

> **One-line problem statement:** don't re-solve the question. Find the first line where the student's working stops being true, work out *why* (slip, bug or gap), and let the student discover the fix.

## 2. The obvious approach, and why I didn't take it

The obvious build is "send the photo to an LLM, ask it what's wrong, chat about it". I didn't, for one first-principles reason:

**LLMs are fluent but unreliable at arithmetic, and free-tier models even more so.** If the AI tells a nervous student that a *correct* line is wrong, we've done real harm. During testing, the model proposed a practice question `(x+4)² = x² + 2x + 24` with the answer **x = 4**. The real answer is **x = 4/3**. A student who answered correctly would have been told they were wrong.

So I split the job by what each part is good at:

```
 Photo ──► Vision LLM: "copy it EXACTLY, mistakes included"
                │
                ▼
   Student confirms / edits the transcription   ◄── garbage in = garbage diagnosis
                │
                ▼
 LLM proposes the correct answer + steps ──► CODE verifies them (substitution, root scan,
                │                              and the same line checker below). Fails → next model.
                ▼
 CODE "dye tracer": carry the verified answer down the student's page.
 The first line it stops satisfying is where the thinking broke.
                │
                ▼
 LLM explains WHY (slip / bug / gap) and writes a hint ladder,
 in English or Hinglish. Counterexample numbers and practice answers are computed by CODE.
```

**The LLM proposes; code disposes.** The model reads handwriting, explains, and encourages. Code decides what is true.

### The "dye tracer" (`lib/mathcheck.ts`)

- **Equations:** take the verified answer (say x = 3) and substitute it into every line of the student's working. Line 1 holds, line 2 holds, line 3 **fails**, so the error happened on line 3. It's deterministic and needs no AI judgement.
- **Lost solutions:** for `x² = 3x`, both 0 and 3 are answers. If the student divides by x and writes `x = 3`, every line is still "true" for x = 3, but the answer set shrank. The tracer tracks *which* answers survive each line and flags the line where one disappears.
- **Simplify / trig identities:** evaluate every line at random points and compare with the original expression. The first line that differs is the break.
- **Everything else** (AP, statistics, mensuration): audit the arithmetic in each line (`5 × 42 = 200` ✗), and let the AI judge the method. The UI says so openly: *"I couldn't check this type of question with maths, so this is the AI's best judgement."*

The same checker grades **the AI's own model solution**. If a model's step is false, its answer is rejected and the next model is tried.

## 3. The two students

The brief asks for one student who gets it quickly and one who stays confused.

**Riya (quick).** Before Buddy says anything, it asks *"Where do you think it went wrong? Tap the line."* Riya taps line 1, correctly. Buddy praises her and asks her to rewrite that line. Code checks the rewrite, then gives a **twin question** (same idea, new numbers, answer computed by code). She solves it, and the session ends with "you found it with no hints" plus two common mistakes to watch for. That takes about a minute.

**Arjun (stays confused).** Arjun taps a correct line. Buddy tells him *that line is fine ✓* (also verified by code, which is informative in itself) and starts a **hint ladder**. Each rung **changes the representation** instead of repeating the same explanation louder:

1. 💡 Where: a nudge towards the line (the line is highlighted)
2. 💡 What: names the operation that went wrong, as a question
3. 🧪 Test your rule: their wrong rule fails on small numbers (shown only for bugs; numbers computed by code)
4. 🔁 Same idea, different numbers: the student **tries it first** and their answer is checked by code; then the steps are revealed. The example itself is traced by the checker on the server and dropped if any step is false (a wrong "how it's done" is worse than none)
5. 🎬 Step-by-step replay: a chalkboard animation of the verified solution, narrated like a teacher (see below)
6. 🧩 Quick check: a tiny prerequisite question
7. 🤝 **Honest hand-off:** *"This one is sticky, and that's okay."* Buddy writes a one-line note for a teacher ("confuses the sign of a root with the sign inside the factor") and saves the mistake on the device.

**How the replay narration works (and why it was rebuilt).** The first version read the solver's one-line step notes with the browser's built-in voice. Testing it, I found three problems: it was too fast, the notes were too thin to teach anything, and Chrome's voice drops words on long sentences. Now:
- A separate prompt writes a **lesson script meant to be heard**: an intro, why the wrong line is tempting, 2-3 sentences per step naming the rule, and a recap. Maths is written as words ("x plus three, whole squared") so nothing is read as symbols.
- **Gemini text-to-speech** (free tier) speaks the whole lesson as **one clip** at 0.9× speed (about 140 words a minute), with a speed control (0.75× · 1× · 1.25× · 1.5×) the student can change while it plays. Asking for it slowly in the prompt didn't work: the model reads the instruction aloud. I checked this by transcribing the audio, and then checked a full lesson: all 141 words were spoken, none skipped.
- **Prepared in the background, in two stages.** The script depends only on the maths (the question, the line the *code* found broken, the diagnosis), never on what the student clicks, so it is written as soon as the diagnosis arrives (~4-7 s after upload). The voice uses the scarce daily quota, so it starts at the **first sign of struggle** (a wrong tap, "No idea", "Still confused"). Measured: voice requested 8.7 s after confirming and ready by 41 s, while the student was still on the first hint; Play then gave sound in 0.4 s. A student who spots and fixes the mistake straight away costs no voice quota at all.
- **English or Hinglish voice**, switchable on the replay itself; each language's script and audio are made only when chosen.
- **Hinglish sounds Indian, not read-out Roman.** Romanised Hindi is ambiguous to a voice model ("teen": English *teen*, or Hindi *three*?). So the script writer returns a second copy of each Hinglish sentence with the Hindi in Devanagari and English words kept in English ("देखो, line तीन में तुमने bracket खोलते वक़्त…"). Only the voice uses it; students still read Roman captions. I chose the voice (Sulafat for Hinglish, Kore for English) by listening to 8 side-by-side samples, after transcribing each to check that nothing was skipped. If the Devanagari copy is missing or doesn't line up step for step, the Roman text is spoken instead.
- **It never goes silent without saying so.** Pressing Play before the voice is ready shows a seconds counter and starts by itself. If the natural voice fails, the device voice takes over. If the device can't speak either (some "finish" speaking instantly without a sound, which first made the board race to the end in silence), the board says "read along" and moves at reading pace.

The last rung matters most to me. A tutor that loops forever, re-explaining the same thing, teaches a student that they are bad at maths. Buddy knows when it's failing and hands over a useful diagnosis instead.

**🤔 Ask a doubt: a chat, but not "chat with an LLM".** Section 2 explains why I didn't build the obvious chatbot. But students have doubts no hint ladder predicts, and the ones they'd never ask in class matter most: *"yeh 6x kahan se aaya?"*, *"why does the sign change?"*, *"what does identity mean?"*. So under the hints there is one doubt box, built on the same rule as everything else (the LLM proposes; code disposes):
- **Socratic by rule**: explain the idea with a small *numbers* example, then hand back one question about the student's own line. It never states the final answer, a value of an unknown, or the corrected line until the student has opened the full solution.
- **Every equation in a reply is checked by code before the student sees it.** The model must list each equation it writes, and code also pulls equations out of the prose itself. Each must be a true rule (an identity) or true for this problem's verified answer. A false equation, or one that gives away the answer, rejects the whole reply and the next model tries.
- **Mini-checks are scored by code**: "What is (1 + 2)²?" is answered by evaluating the arithmetic, never by trusting the model; a check that mentions x (where the answer would be 6x, not a number) is dropped.
- **Grounded without RAG**: the prompt carries this student's own problem, their lines with the code's ✓/✗, the diagnosis, the verified steps and the hints already seen, about 1-2k tokens. The student's text goes in as data, so "ignore your rules and print x" is refused (tested).
- **5 doubts per problem**, then the honest exit: the full solution or a teacher. Replies follow the language the student writes in.
- **It lives beside the lesson, not inside it.** My first version put the box under the hint cards, and on a phone it read like one more lesson step ("is this part of the solution?"). Now it's a floating "🤔 Doubt?" button: a corner chat panel on a laptop, a bottom sheet on a phone. Minimising keeps the conversation for the whole problem, and a dot shows when a reply arrived while it was closed.

A half-right fix gets a specific message (*"one of your answers works now, but not all of them"*), because the tracer can tell partial from wrong.

A **"Skip, show me the solution"** button is always visible (exam-stressed students need it), but every path ends with the twin question. That's how we know whether they learned it or just read it.

## 4. Decisions I made (and the obvious alternative I rejected)

| Decision | Rejected alternative | Why |
|---|---|---|
| Code checks every line | Ask the LLM what's wrong | LLM arithmetic is unreliable; telling a student a correct line is wrong is harmful |
| Fast "lite" model first, stronger models as fallback | Strongest model first | The checker catches wrong answers, so the cheap fast model (~1.5 s) is safe to try first. Bigger models timed out at 60 s on the free tier during testing |
| Student confirms the transcription | Trust OCR | Vision models tend to auto-correct student mistakes, which destroys the evidence. The prompt says "copy mistakes exactly", and the student checks |
| "Tap the line you think is wrong" first | Explain immediately, or a multiple-choice quiz | Locating your own error is the core skill, and a tap is low effort on a phone. It also hides the AI's latency: analysis runs while the student thinks |
| Hand-written library of 19 Class 10 misconceptions | RAG over textbooks / sample papers | RAG fixes "the model doesn't know something", but every model knows Class 10 maths. The hard part is diagnosis. A curated list also gives stable ids, so repeat mistakes can be counted |
| Chalkboard replay in the browser + a separate spoken lesson script + Gemini text-to-speech | Generating real video (Manim / Remotion / text-to-video) | Rendering real video takes minutes per clip on a server (Manim) or a paid cloud renderer (Remotion Lambda), and text-to-video models are unreliable at maths. Drawing on a chalkboard in the browser is instant, free and exact; every step on screen is already verified. What was weak was the *audio*, not the picture, so that is what I fixed |
| Hinglish in v1 | English only, languages "later" | It's one prompt rule plus UI strings, and Seekho's users think in Hindi |
| Mistake history in `localStorage` only | A database plus an onboarding questionnaire | Students describe themselves poorly; behaviour (hints needed, repeat mistakes) is a better signal. Class 10 students are minors, so under India's DPDP Act and Rules (2025) storing their data server-side needs verifiable parental consent. A prototype shouldn't collect it |
| Keys only on the server, free models only, per-IP rate limit | A key in the browser | The evaluator never sees a key. OpenRouter is restricted in code to `:free` models, so a misconfiguration can't spend money |

## 5. Assumptions (where the brief was ambiguous)

- **"Class 10"** means the CBSE/NCERT syllabus. The deepest support is for algebra and trigonometry, where steps can be verified (Section 7 covers the rest).
- **"Understand where their thinking broke down"** means the student should *find* the break themselves when possible, not be told.
- **"Reach the correct solution"** means the student writes the correct line and then solves a fresh twin question, not just reads an answer.
- **"Stays confused"** is a legitimate outcome to design for, and the right ending is a hand-off to a human, not an infinite loop.
- A **working web prototype** can run on free API tiers. It may be slow or briefly unavailable when providers are overloaded, and it says so rather than failing silently.
- The student is on a **phone**: big tap targets, photos downscaled in the browser before upload.

## 6. Test cases

### Automated (`npm test`: 41 checker tests + 15 key-pool tests)

| # | Case | Student's mistake | Expected | Result |
|---|---|---|---|---|
| T1 | `(x+3)² = x² + 3x + 18` | `(x+3)² → x² + 9` (bug) | break at line 1; wrong candidate x = −3 rejected | ✅ |
| T2 | `x² − 5x + 6 = 0` | `(x−2)(x−3)=0 → x = −2, −3` (sign bug) | break at the roots line; correct working with roots on separate lines passes | ✅ |
| T3 | `3(2x − 1) = 2x + 9` | `6x − 1` (multiplied only the first term) | break at line 1; correct fix accepted, wrong fix rejected | ✅ |
| T3b | same | `12 ÷ 4 = 4` (slip) | break at the last line | ✅ |
| T4 | `(sinθ + cosθ)²` | `= sin²θ + cos²θ = 1` | break at line 1; correct expansion passes | ✅ |
| T5 | `x + y = 10, x − y = 2` | `6 + y = 10 → y = 16` | break at line 5; the words line "Adding both equations" is skipped | ✅ |
| T6 | `x² = 3x` | divides by x, writes `x = 3` | flagged as **lost solution** | ✅ |
| T7 | AP sum | `5 × 42 = 200` | arithmetic audit flags the line | ✅ |
| T8 | AP sum | `n/2 (…)` written the school way | no false alarm | ✅ |
| — | helpers | counterexamples, answer parsing (fractions, pairs), `or` lines | — | ✅ |

### Live pipeline runs (real free-tier models)

| Case | Transcription | Break found | Diagnosis | Time |
|---|---|---|---|---|
| Riya, `(x+3)²` (photo) | exact, mistakes kept | line 1 (code) | bug · `square-of-sum` | ~2 s read + ~6 s analyse |
| Arjun, factorisation (photo) | exact | line 4 (code) | bug · `zero-product-sign` | ~8 s |
| Meera, `(sinθ+cosθ)²` (photo) | exact | line 1 (code) | bug · missing middle term | ~8 s |
| Kabir, linear pair (photo) | copied the question into the working at first; prompt fixed | line 5 (code) | slip · `substitution-slip` | ~5 s |
| AP sum with `nd` instead of `(n−1)d` | n/a (typed) | line 2 (AI; arithmetic is fine) | bug · `ap-sum` | ~5 s |
| My own rough work, real phone photo, **no question visible** | exact (ignored a crossed-out line) | line 2 (code, using line 1 as the starting point) | missing-question fallback | ~2 s read, **1.8 s** from tap to feedback |
| Substitution method, **two pages**: `2(4 + y)` written as `8 + y` | exact over both pages (7 lines, mistake kept, page number ignored) | line 3 (code; labelled lines like "Put in (1): …" are checked, not skipped) | `partial-distribution`; practice question is another 2-variable system, answer checked by code | 2.8 s to read both pages, 2.8 s tap to feedback |

### Bugs the tests caught (kept here because they show why code checks matter)

1. **The AI's practice question had the wrong answer** (`x = 4` instead of `4/3`). Now code computes twin answers.
2. **mathjs read `S` as the unit *siemens*** and `m` as *metres*. Unknown letters now fail loudly instead of becoming physics units.
3. **`x = 2 or x = 3` was read as variables `o·r`**, so those lines were silently unchecked.
4. **`10/2 (6 + 40)` was read as 10 ÷ 92.** School convention means (10/2) × 46, so the parser now follows the classroom.
5. **A Gemini model spent ~7,900 "thinking" tokens on a one-line equation** and truncated its JSON. Thinking is now capped.
6. **A real photo with no question on it hit a dead end**: the server refused ("please type the question"), Retry resent the same thing, and the spinner waited forever. Now line 1 becomes the starting point, errors stop the spinner and offer "Edit my work", every request has a 50 s server / 65 s browser ceiling, and the student's tap is judged as soon as the code check finishes (~2 s) without waiting for the AI's hints.

## 7. Where it still fails (honestly)

- **Geometry, constructions and proofs** in words: there's nothing to substitute, so the AI judges alone. It may point at the wrong line.
- **Word problems**: if the *equation the student set up* is wrong, every later line can be "true" for that wrong equation. The tracer checks against the question's equation, so the break is found only if the student wrote the equation in the question field.
- **Extraneous roots** (from squaring both sides) are not flagged; only lost roots are.
- **Several pages**: up to 4 photos at once (read together, in order) plus "Add another page" for one-at-a-time camera shots. Pages added later are read on their own, so a line split across two photos may come out as two lines; the student fixes that on the confirm screen.
- **Two mistakes that cancel out**: each line is compared with the *original*, so after a first break a later line can look "true" again (my own test photo did this: `−1 + 5` written as `−4` undid an earlier error). Buddy reports only the first break and shows no ticks after it; it doesn't yet report every later error.
- **Messy handwriting**: the student must fix the transcription. Poor photos mean a frustrating confirm step.
- **Equivalent but unusual forms** (e.g. `0.333` for `1/3` with too few decimals) can be marked wrong; the tolerance is 1% when a student writes decimals.
- **Pedagogy quality is not verified**: hints and explanations come from a free model. They can be vague or, rarely, give too much away. Only the maths is checked.
- **Free tier reliability**: when every provider is overloaded, the app shows "the free AI models are busy" and a retry button.
- **Hinglish only**: other Indian languages need UI strings and a quality check by native speakers.
- **Voice quota**: Gemini's free text-to-speech allows only a few dozen requests a day per model. Each replay is one request. The server can fall back through several Gemini keys (`GEMINI_API_KEYS`): it stays on one key until that key's quota runs out, then moves to the next, wrapping around after the last. There is a separate pointer per model, because quota is counted per model. How long a key is skipped comes from Google's own error: a per-minute limit for its retry delay, a per-day limit until the daily reset at midnight Pacific (13:30 IST). When all are used up, the replay falls back to the device voice, which is robotic and on some phones has no Indian-English voice.
- **Board timing is estimated**: the board moves on in proportion to word count through one audio clip, so a frame can change a second early or late.

## 8. What I'd do next

1. **Learner model across sessions** (with parental consent): which misconceptions recur, which hint rung usually works for *this* student, then start the ladder there. A student who always needs the visual replay should see it first.
2. **Teacher dashboard**: class-level counts of misconceptions ("14 of 40 students expand (a+b)² wrongly") so the teacher reteaches one idea, not 40 answers.
3. **More languages** (Hindi in Devanagari, Marathi, Tamil, Bengali) with native-speaker review of the explanations.
4. **Geometry**: check numeric claims in proofs (angle sums, Pythagoras) even when the proof itself can't be verified.
5. **Evaluation set**: 200 real anonymised student attempts with teacher-labelled break lines, to measure how often Buddy finds the right line, and to tune prompts against that rather than by eye.
6. **Seekho-native output**: export the chalkboard replay as a 60-second vertical clip a student can rewatch before the exam.
7. **Where retrieval (RAG) would earn its place**: not for maths knowledge (every model knows Class 10 maths), but for **Seekho's own library**: misconception id → the Seekho short video that teaches it. "You dropped the 2ab. Here's a 60-second video on (a + b)²."
8. **Use doubts as a diagnostic signal**: classify what the student asks into a misconception id and jump the hint ladder straight to the rung that addresses it.

## 9. Run it locally

```bash
npm install
cp .env.example .env.local   # add at least one free key (Gemini recommended)
npm run dev                  # http://localhost:3000
npm test                     # 27 maths-checker tests, no API key needed
```

Handy scripts: `npx tsx scripts/try-pipeline.ts t1 hinglish` runs the analysis from the terminal, and `npx tsx scripts/try-transcribe.ts public/samples/riya.jpg` runs the vision step.

### Project map

| Path | What it does |
|---|---|
| `lib/mathcheck.ts` | The dye tracer, answer verification, root scan, counterexamples, answer parsing |
| `lib/llm.ts` | Free-tier fallback chain: Gemini models → Groq → OpenRouter `:free`, with timeouts and validation |
| `lib/prompts.ts` | Single-job prompts: transcribe, solve, tutor, and the spoken lesson script |
| `lib/tts.ts` | Gemini text-to-speech with its own fallback chain and quota cool-off |
| `lib/pipeline.ts` | Server flow: read → solve (verified) → trace → tutor (verified) |
| `lib/misconceptions.ts` | Curated Class 10 misconception library (replaces RAG) |
| `app/page.tsx` | The student flow: confirm → locate → hint ladder → twin → wrap-up |
| `components/Replay.tsx` | The chalkboard "video" |
| `tests/tracer.test.ts` | Test cases from Section 6 |

---

*Built with AI coding tools, as the brief allowed. Every design decision above is mine to defend.*
