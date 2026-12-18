# ClassRoom Buddy

**A Class 10 student photographs their maths attempt. Buddy finds the exact line where their thinking slipped, and helps them fix it themselves.**

🔗 **Live demo:** _add Netlify link_  ·  🎬 **Demo video (under 5 min):** _add link_  ·  💻 **Code:** [github.com/BelalRaza/ClassRoom-Buddy](https://github.com/BelalRaza/ClassRoom-Buddy)

Built for the Seekho take-home assignment, December 2026.

---

## At a glance

| | |
|---|---|
| **Who it's for** | Class 10 students (CBSE / NCERT maths), mostly on phones |
| **What it does** | Reads a photo of the student's working, finds the **first wrong line**, and guides the student to fix it with hints, not answers |
| **What makes it different** | It looks at the student's **attempt**, not just the question. And every piece of maths shown to the student is **checked by code**, not trusted from the AI |
| **Languages** | English and Hinglish (text and voice) |
| **Built with** | Next.js, React, TypeScript, mathjs, free-tier AI models (Gemini, Groq, OpenRouter) |
| **Cost to run** | ₹0: free AI tiers only, and the code refuses to call paid models |

## Contents

1. [The problem](#the-problem)
2. [How a student uses it](#how-a-student-uses-it)
3. [Features](#features)
4. [How it works](#how-it-works)
5. [Key decisions](#key-decisions)
6. [Safety and privacy](#safety-and-privacy)
7. [Getting started](#getting-started)
8. [Tests](#tests)
9. [Assumptions](#assumptions)
10. [Limitations](#limitations)
11. [What's next](#whats-next)
12. [Project structure](#project-structure)

---

## The problem

The brief asks to help a student understand **where their thinking broke down**. It does not ask to solve the question.

Popular tools (Photomath, Gauth, ChatGPT) read the **question** and ignore the student's **attempt**. But the attempt is the most useful thing we have: a wrong line shows *how the student thinks*. So Buddy works on the student's own lines, one by one.

A wrong line can come from three very different places, and each needs a different response:

| Kind of mistake | In plain words | Example | What Buddy does |
|---|---|---|---|
| **Slip** | "I know this, I was careless" | `12 ÷ 4 = 4` | Points at the line and lets them fix it. Nothing more. |
| **Bug** | "I'm following a rule, but the rule is wrong" | `(x+3)² = x² + 9` | Makes **their own rule** fail on small numbers: `(1+2)² = 9`, but `1² + 2² = 5` |
| **Gap** | "I never learned this bit" | can't read the roots of `(x−2)(x−3) = 0` | Steps back to the missing idea, then returns |

> **In one line:** don't re-solve the question. Find the first line where the student's working stops being true, work out *why* (slip, bug or gap), and let the student discover the fix.

## How a student uses it

The brief asks for two kinds of student: one who gets it quickly and one who stays confused.

```
 Take a photo ──► Check what Buddy read ──► "Where do you think it went wrong? Tap the line."
                                                  │
                         ┌────────────────────────┴───────────────────────────────┐
                taps the wrong line                                taps a correct line / "no idea"
                         │                                                        │
            rewrites it ✓ (code checks)                              hint ladder, up to 7 rungs
                         │                                            ┌───────────┴─────────────┐
                         │                                   fixes the line, or          reaches rung 7:
                         │                                 opens the full solution       honest hand-off
                         ▼                                            ▼
                      a "twin" question (same idea, new numbers), 2 tries
                         │                                            │
                solved ✓ → wrap-up                     missed twice → honest hand-off
```

**Riya gets it quickly.** Buddy asks her to tap the line she thinks is wrong. She taps line 1, the line that really is wrong. Buddy praises her and asks her to rewrite it, and code checks the rewrite. She then gets a **twin question** (same idea, new numbers) and solves it. Total time: about a minute.

**Arjun stays confused.** He taps a line that is actually fine. Buddy tells him so (that's useful information too) and starts a **hint ladder**. Each rung explains the idea **in a new way** instead of repeating itself louder:

| Rung | What the student sees |
|---|---|
| 💡 Where | A nudge towards the wrong line, which is highlighted |
| 💡 What | Names the step that went wrong, as a question |
| 🧪 Test your rule | Their wrong rule fails on small numbers (for "bug" mistakes) |
| 🔁 Same idea, different numbers | A worked example. The student **tries it first**, and code checks their answer |
| 🎬 Step-by-step replay | A chalkboard animation of the correct solution, narrated in English or Hinglish |
| 🧩 Quick check | A tiny question on the idea underneath |
| 🤝 Honest hand-off | *"This one is sticky, and that's okay."* Buddy writes a one-line note for a teacher |

The last rung matters most to me. A tutor that loops forever teaches a student that they are bad at maths. Buddy knows when it is not working and hands over a useful note instead.

A **"Show full solution"** button is always visible, because exam-stressed students need an exit. But after a fixed line or the full solution, there is always a twin question with **2 tries**: that's how we know they learned it, not just read it. Missing it twice, or reaching rung 7, ends with the honest hand-off instead of another loop.

## Features

| Feature | What the student gets | Why it matters |
|---|---|---|
| 📸 **Photo to lines** | Handwriting turned into lines, **mistakes kept exactly**. Up to 4 pages at once, or add pages one by one | AI readers tend to quietly "fix" mistakes, which destroys the evidence. The student confirms what was read |
| 🎯 **"Tap the wrong line"** | The student finds the mistake first, before any explanation | Finding your own error is the real skill, and the analysis runs while they think |
| ✅ **Code-checked maths** | Every line gets a ✓ or ✗ from code, not from the AI's opinion | Telling a nervous student a correct line is wrong does real harm |
| 🪜 **Hint ladder** | 7 rungs, each a different way of explaining | Repeating the same explanation louder doesn't help |
| 🔁 **Twin question** | A fresh question with the same idea, 2 tries; the answer is computed by code | Proves the student learned it |
| 🎬 **Chalkboard replay with voice** | An animated, narrated walk-through of the correct steps, with speed control (0.75× to 1.5×) | Some students need to see and hear it |
| 🗣️ **Hinglish** | All text and the voice in Hinglish, spoken from Devanagari so it sounds natural | Seekho's learners think in Hindi |
| 🤔 **Ask a doubt** | A floating chat button for the questions students won't ask in class: *"yeh 6x kahan se aaya?"* | Guides with questions, never just hands over the answer, and every equation in a reply is checked by code |

<details>
<summary><b>Read more: how the chalkboard replay and voice work</b></summary>

The first version read the solver's one-line notes with the browser's built-in voice. Testing it, I found it was too fast, the notes were too thin to teach anything, and Chrome's voice skipped words on long sentences. Now:

- **A lesson script written to be heard.** A separate prompt writes an intro, why the wrong line is tempting, 2-3 sentences per step naming the rule, and a recap. Maths is written as words ("x plus three, whole squared") so nothing is read out as symbols.
- **Gemini text-to-speech** (free tier) speaks the whole lesson as **one clip** at 0.9× speed (about 140 words a minute). The student can change speed while it plays. Asking for "slowly" in the prompt didn't work: the model read the instruction aloud. I checked this by transcribing the audio, and confirmed a full lesson was spoken with all 141 words, none skipped.
- **Prepared in the background, in two stages.** The script depends only on the maths, so it is written as soon as the mistake is found (~4-7 s after upload). The voice uses scarce daily quota, so it starts only at the **first sign of struggle** (a wrong tap, "Still confused"). Measured: voice ready by 41 s while the student was still on the first hint, then Play gave sound in 0.4 s. A student who fixes the mistake straight away uses no voice quota at all.
- **Hinglish sounds Indian, not read-out Roman.** Romanised Hindi is ambiguous to a voice model ("teen": English *teen*, or Hindi *three*?). So the script writer also returns each Hinglish sentence with the Hindi in Devanagari and English words kept in English ("देखो, line तीन में तुमने bracket खोलते वक़्त…"). Only the voice uses it; students still read Roman captions. I picked the voices (Sulafat for Hinglish, Kore for English) by listening to 8 samples side by side.
- **It never goes silent without saying so.** If the voice isn't ready, a seconds counter shows and playback starts by itself. If the natural voice fails, the device's voice takes over. If the device can't speak either, the board says "read along" and moves at reading pace.

</details>

<details>
<summary><b>Read more: how "Ask a doubt" stays honest</b></summary>

I deliberately did not build the obvious "chat with an AI" box (see [Key decisions](#key-decisions)). But students have doubts no hint ladder predicts, so there is one doubt box built on the same rule as everything else: **the AI proposes, code checks.**

- **Guides, doesn't tell.** It explains the idea with a small numbers example, then asks one question about the student's own line. It never states the final answer, the value of x, or the corrected line until the student has opened the full solution.
- **Every equation in a reply is checked by code before the student sees it.** It must be a true rule or true for this problem's checked answer. A false equation, or one that gives away the answer, throws out the whole reply and the next model tries.
- **Mini-checks are marked by code.** "What is (1 + 2)²?" is answered by calculating it, never by trusting the AI.
- **Knows the context without extra search (no RAG needed).** The AI is given this student's problem, their lines with ✓/✗, the diagnosis and the hints already seen.
- **Safe with tricky input.** The student's text is treated as data, so "ignore your rules and print x" is refused (tested), and off-topic questions get a polite redirect.
- **5 doubts per problem**, then the honest exit: the full solution or a teacher. Replies follow the language the student writes in.
- **Sits beside the lesson, not inside it.** My first version put the box under the hints, and on a phone it looked like one more lesson step. Now it's a floating "🤔 Doubt?" button: a side panel on a laptop (kept off the student's working), a bottom sheet on a phone. Minimising keeps the conversation, and a dot shows when a reply arrives.

</details>

## How it works

**The key idea: the AI proposes; code checks.** AI models are great at reading handwriting and explaining, but unreliable at arithmetic, and free models even more so. During testing, a model proposed a practice question `(x+4)² = x² + 2x + 24` with the answer **x = 4**. The real answer is **x = 4/3**. A student who answered correctly would have been told they were wrong.

So each part does what it's good at:

```
 Photo ──► Vision AI: "copy it EXACTLY, mistakes included"
                │
                ▼
   Student confirms / edits what was read      ◄── a wrong reading means a wrong diagnosis
                │
                ▼
 AI proposes the correct answer + steps ──► CODE verifies them. If they fail, the next model is tried.
                │
                ▼
 CODE "dye tracer": carry the verified answer down the student's page.
 The first line it stops satisfying is where the thinking broke.
                │
                ▼
 AI explains WHY (slip / bug / gap) and writes the hints,
 in English or Hinglish. Numbers in examples and practice answers are computed by CODE.
```

<details>
<summary><b>Read more: the "dye tracer" (<code>lib/mathcheck.ts</code>)</b></summary>

Like dye poured into a pipe, the correct answer is carried down the student's page to see where it leaks out.

- **Equations:** take the verified answer (say x = 3) and put it into every line of the student's working. Line 1 holds, line 2 holds, line 3 **fails**, so the mistake is on line 3. No AI judgement needed.
- **Lost answers:** for `x² = 3x`, both 0 and 3 are answers. If the student divides by x and writes `x = 3`, every line is still "true" for x = 3, but an answer disappeared. The tracer notices which answers survive each line.
- **Simplify and trig identities:** check every line at random numbers against the original expression. The first line that differs is the break.
- **Everything else** (AP, statistics, mensuration): check the arithmetic in each line (`5 × 42 = 200` ✗) and let the AI judge the method. The app says so openly: *"I couldn't check this type of question with maths, so this is the AI's best judgement."*

The same checker grades **the AI's own solution**: if one of its steps is false, that answer is rejected and the next model is tried. A half-right fix gets a specific message (*"one of your answers works now, but not all of them"*).

</details>

**Reliability on free tiers.** If one AI model is busy or wrong, the next is tried automatically: Gemini models → Groq → OpenRouter (free models only). For Gemini, several keys can be pooled: the app stays on one key until its quota runs out, then moves to the next, and reads Google's own error to know how long to wait before trying that key again.

## Key decisions

Each row is a choice I made, and the obvious option I turned down.

| Decision | Rejected alternative | Why |
|---|---|---|
| Code checks every line | Ask the AI what's wrong | AI arithmetic is unreliable; telling a student a correct line is wrong is harmful |
| Fast "lite" model first, stronger models as fallback | Strongest model first | The checker catches wrong answers, so the cheap fast model (~1.5 s) is safe to try first. Bigger models timed out at 60 s on the free tier during testing |
| Student confirms what was read | Trust the photo reader | Vision models tend to auto-correct student mistakes, which destroys the evidence |
| "Tap the line you think is wrong" first | Explain immediately, or a multiple-choice quiz | Finding your own error is the core skill, and a tap is easy on a phone. It also hides the AI's waiting time |
| Hand-written library of 19 Class 10 misconceptions | RAG over textbooks / sample papers | RAG helps when the AI doesn't know something, but every model knows Class 10 maths. The hard part is diagnosis. A fixed list also gives stable ids, so repeat mistakes can be counted |
| One doubt box, checked by code, beside the lesson | An open "chat with the AI" | An open chat hands over answers and can't be checked. A focused box keeps the student thinking |
| Chalkboard replay in the browser + spoken lesson + Gemini text-to-speech | Generating real video (Manim / Remotion / text-to-video) | Real video takes minutes per clip or a paid renderer, and text-to-video models are unreliable at maths. The browser chalkboard is instant, free and exact. What was weak was the *audio*, so that is what I fixed |
| Hinglish in version 1 | English only, languages "later" | It's one prompt rule plus UI text, and Seekho's users think in Hindi |
| Mistake history on the device only | A database plus a sign-up questionnaire | Class 10 students are minors; storing their data on a server needs verifiable parental consent under India's DPDP Act and Rules (2025). A prototype shouldn't collect it |
| Keys only on the server, free models only, rate limit per visitor | A key in the browser | The evaluator never sees a key, and a misconfiguration can't spend money |

## Safety and privacy

- **No accounts, no student data on a server.** Mistake history stays in the browser (`localStorage`).
- **API keys never reach the browser.** They live in server environment variables only, and are never committed.
- **Free models only.** OpenRouter calls are limited in code to `:free` models.
- **Rate limits** on every AI route, per visitor (by IP address), so the free quota can't be drained.
- **Student text is treated as data, not instructions,** so prompt tricks ("ignore your rules…") don't work.

## Getting started

**You need:** Node.js 20 or newer, and at least one free AI key ([Gemini](https://aistudio.google.com/apikey) recommended, as it reads handwriting best).

```bash
npm install
```

```bash
cp .env.example .env.local   # then paste your key(s) into .env.local
```

```bash
npm run dev                  # open http://localhost:3000
```

```bash
npm test                     # 41 maths-checker tests + 15 key-pool tests, no API key needed
```

Not sure what to upload? The home page has four sample photos (Riya, Arjun, Meera, Kabir) to try in one tap.

**Environment variables** (in `.env.local`, or your hosting provider's settings):

| Variable | Needed? | What it's for |
|---|---|---|
| `GEMINI_API_KEY` | Recommended | Main AI: reading photos, solving, hints and voice |
| `GEMINI_API_KEYS` | Optional | More Gemini keys, comma-separated, used when one runs out of daily quota |
| `GROQ_API_KEY` | Optional | Backup AI if Gemini is busy |
| `OPENROUTER_API_KEY` | Optional | Second backup, free models only |
| `GEMINI_MODELS`, `GROQ_MODELS`, `OPENROUTER_MODELS` | Optional | Change which models are tried, in order |
| `LLM_TIMEOUT_MS`, `RATE_LIMIT_PER_10MIN` | Optional | Time limit per AI call, requests allowed per visitor every 10 minutes |

**Handy scripts** (run the AI steps from the terminal, no browser needed):

```bash
npx tsx scripts/try-pipeline.ts t1 hinglish             # analyse a test case
```

```bash
npx tsx scripts/try-transcribe.ts public/samples/riya.jpg   # read a photo
```

## Tests

### Automated (`npm test`: 41 checker tests + 15 key-pool tests)

| # | Case | Student's mistake | Expected | Result |
|---|---|---|---|---|
| T1 | `(x+3)² = x² + 3x + 18` | `(x+3)² → x² + 9` (bug) | break at line 1; wrong answer x = −3 rejected | ✅ |
| T2 | `x² − 5x + 6 = 0` | `(x−2)(x−3)=0 → x = −2, −3` (sign bug) | break at the roots line; correct working passes | ✅ |
| T3 | `3(2x − 1) = 2x + 9` | `6x − 1` (multiplied only the first term) | break at line 1; correct fix accepted, wrong fix rejected | ✅ |
| T3b | same | `12 ÷ 4 = 4` (slip) | break at the last line | ✅ |
| T4 | `(sinθ + cosθ)²` | `= sin²θ + cos²θ = 1` | break at line 1; correct expansion passes | ✅ |
| T5 | `x + y = 10, x − y = 2` | `6 + y = 10 → y = 16` | break at line 5; the words line "Adding both equations" is skipped | ✅ |
| T6 | `x² = 3x` | divides by x, writes `x = 3` | flagged as a **lost answer** | ✅ |
| T7 | AP sum | `5 × 42 = 200` | arithmetic check flags the line | ✅ |
| T8 | AP sum | `n/2 (…)` written the school way | no false alarm | ✅ |
| T9 | Substitution method (2 variables) | `2(4 + y)` written as `8 + y` | break at line 3; labelled lines like "Put in (1): …" are checked | ✅ |
| T10 | Doubt box replies | a false rule, or `x = 3` before the solution is opened | reply rejected; true rules and examples pass | ✅ |
| T11 | Gemini key pool | a key hits its daily / per-minute quota | moves to the next key, wraps around, waits as long as Google says | ✅ |

### Live runs with real free-tier models

| Case | Reading the photo | Mistake found | Diagnosis | Time |
|---|---|---|---|---|
| Riya, `(x+3)²` (photo) | exact, mistakes kept | line 1 (code) | bug · `square-of-sum` | ~2 s read + ~6 s analyse |
| Arjun, factorisation (photo) | exact | line 4 (code) | bug · `zero-product-sign` | ~8 s |
| Meera, `(sinθ+cosθ)²` (photo) | exact | line 1 (code) | bug · missing middle term | ~8 s |
| Kabir, two equations (photo) | copied the question into the working at first; prompt fixed | line 5 (code) | slip · `substitution-slip` | ~5 s |
| AP sum with `nd` instead of `(n−1)d` | n/a (typed) | line 2 (AI; arithmetic is fine) | bug · `ap-sum` | ~5 s |
| My own rough work, real phone photo, **no question visible** | exact (ignored a crossed-out line) | line 2 (code, using line 1 as the start) | missing-question fallback | ~2 s read, **1.8 s** tap to feedback |
| Substitution method, **two pages** | exact over both pages (7 lines, mistake kept) | line 3 (code) | `partial-distribution`; practice question checked by code | 2.8 s to read, 2.8 s tap to feedback |
| Doubt box: 7 tricky questions | n/a | n/a | Hinglish doubt, "just tell me the answer", a prompt-injection attempt and an off-topic question all handled; answer never leaked | 1-4 s each |

### Bugs the tests caught

Kept here because they show why code checks matter:

1. **The AI's practice question had the wrong answer** (`x = 4` instead of `4/3`). Now code computes practice answers.
2. **The maths library read `S` as the unit *siemens*** and `m` as *metres*. Unknown letters now fail loudly instead of becoming physics units.
3. **`x = 2 or x = 3` was read as variables `o·r`**, so those lines were silently unchecked.
4. **`10/2 (6 + 40)` was read as 10 ÷ 92.** School convention means (10/2) × 46, so the parser now follows the classroom.
5. **A Gemini model spent ~7,900 "thinking" tokens on a one-line equation** and cut off its answer. Thinking is now capped.
6. **A real photo with no question on it hit a dead end** and the spinner waited forever. Now line 1 becomes the starting point, errors stop the spinner, and every request has a time limit.
7. **A doubt-box quick check asked "What is 2 × x × 3?" with the answer 6** (the real answer is 6x). Checks that mention the unknown are now dropped.

## Assumptions

Where the brief was open to interpretation, I assumed:

- **"Class 10"** means the CBSE / NCERT syllabus. The deepest support is for algebra and trigonometry, where steps can be checked by code.
- **"Understand where their thinking broke down"** means the student should *find* the mistake themselves when possible, not be told.
- **"Reach the correct solution"** means the student writes the correct line and then solves a fresh twin question, not just reads an answer.
- **"Stays confused"** is a real outcome to design for, and the right ending is a hand-off to a teacher, not an endless loop.
- A **working prototype** can run on free AI tiers. It may be slow when providers are busy, and it says so instead of failing silently.
- The student is on a **phone**: big tap targets, and photos shrunk in the browser before upload.

## Limitations

Where it still fails, honestly:

| Area | What happens |
|---|---|
| **Geometry and written proofs** | Nothing to calculate, so the AI judges alone and may point at the wrong line |
| **Word problems** | If the student sets up the wrong equation, later lines can all look "true". The break is found only if the correct equation is in the question |
| **Extra answers from squaring** | Lost answers are flagged; extra (extraneous) ones are not |
| **Several pages** | Pages added one by one are read separately, so a line split across two photos may come out as two lines (fixable on the confirm screen) |
| **Two mistakes that cancel out** | Only the first mistake is reported; later ones aren't yet |
| **Messy handwriting** | The student has to fix what was read |
| **Unusual but correct answers** | e.g. `0.333` for `1/3` with too few decimals can be marked wrong (1% tolerance for decimals) |
| **Teaching quality** | Hints and explanations come from a free model. They can be vague; only the maths is checked |
| **Free-tier limits** | When every provider is busy, the app says so and offers a retry |
| **Voice quota** | Free text-to-speech allows a few dozen clips a day per key; after that the device's voice takes over, which sounds robotic |
| **Board timing** | The chalkboard moves with the voice by estimate, so a step can change a second early or late |
| **Languages** | Only English and Hinglish so far |

## What's next

1. **Remember each learner** (with parental consent): which mistakes recur and which hint usually works for *this* student, then start there.
2. **Teacher dashboard**: class-level counts ("14 of 40 students expand (a+b)² wrongly"), so the teacher reteaches one idea, not 40 answers.
3. **Link mistakes to Seekho videos.** This is where retrieval (RAG) would actually help: not for maths knowledge, but to match each mistake to the Seekho short video that teaches it. *"You dropped the 2ab. Here's a 60-second video on (a + b)²."*
4. **More languages** (Hindi in Devanagari, Marathi, Tamil, Bengali), reviewed by native speakers.
5. **Geometry**: check the numbers in proofs (angle sums, Pythagoras) even when the proof itself can't be checked.
6. **Measure accuracy**: 200 real anonymised student attempts with teacher-marked mistakes, to measure how often Buddy finds the right line.
7. **Export the replay** as a 60-second vertical clip a student can rewatch before the exam.
8. **Use doubts as a signal**: if a student's doubt shows which misconception they have, jump the hint ladder straight to the rung for it.

## Project structure

| Path | What it does |
|---|---|
| `app/page.tsx` | The student's journey: upload → confirm → find the line → hints → twin question → wrap-up, plus the doubt box |
| `app/api/*` | Server routes: `transcribe`, `solve`, `tutor`, `lesson`, `speak`, `doubt` |
| `components/Replay.tsx` | The chalkboard "video" with voice and speed control |
| `lib/mathcheck.ts` | The dye tracer: line checking, answer verification, counterexamples, doubt-box claim checks |
| `lib/pipeline.ts` | Server flow: read → solve (verified) → trace → hints, lesson and doubt replies (verified) |
| `lib/prompts.ts` | One focused prompt per job: read, solve, tutor, lesson script, doubt |
| `lib/llm.ts` | Free-tier fallback chain: Gemini → Groq → OpenRouter `:free`, with timeouts and validation |
| `lib/keys.ts` | Gemini key pool: stays on one key until its quota runs out, then moves on |
| `lib/tts.ts` | Gemini text-to-speech with its own fallback chain |
| `lib/misconceptions.ts` | The library of 19 common Class 10 mistakes |
| `lib/ui-text.ts` | All on-screen text in English and Hinglish |
| `tests/` | `tracer.test.ts` (maths checker) and `keys.test.ts` (key pool) |
| `scripts/` | Terminal tools to try the AI steps without the browser |

---

*Built with AI coding tools, as the brief allowed. Every design decision above is mine to defend.*
