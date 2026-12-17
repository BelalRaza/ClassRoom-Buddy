import type { Transcription } from "./types";

/**
 * Built-in demo students. Their photos are in public/samples; the transcription
 * is pre-filled so an evaluator can try the app without a photo or a camera.
 * Uploading any photo (including these) goes through the real vision model.
 */
export const SAMPLES: { id: string; name: string; blurb: string; image: string; t: Transcription }[] = [
  {
    id: "riya", name: "Riya", blurb: "Expands a square (quick learner)", image: "/samples/riya.jpg",
    t: { question_text: "Solve for x: (x + 3)² = x² + 3x + 18", question_math: ["(x + 3)^2 = x^2 + 3x + 18"], task: "solve_equation", variables: ["x"], lines: ["x^2 + 9 = x^2 + 3x + 18", "9 = 3x + 18", "3x = -9", "x = -3"], legibility: "good", unclear: [] },
  },
  {
    id: "arjun", name: "Arjun", blurb: "Factorises a quadratic (stays confused)", image: "/samples/arjun.jpg",
    t: { question_text: "Solve by factorisation: x² − 5x + 6 = 0", question_math: ["x^2 - 5x + 6 = 0"], task: "solve_equation", variables: ["x"], lines: ["x^2 - 2x - 3x + 6 = 0", "x(x - 2) - 3(x - 2) = 0", "(x - 2)(x - 3) = 0", "x = -2, x = -3"], legibility: "good", unclear: [] },
  },
  {
    id: "meera", name: "Meera", blurb: "Trigonometry simplification", image: "/samples/meera.jpg",
    t: { question_text: "Simplify: (sinθ + cosθ)²", question_math: ["(sin(theta) + cos(theta))^2"], task: "simplify", variables: ["theta"], lines: ["= sin^2(theta) + cos^2(theta)", "= 1"], legibility: "good", unclear: [] },
  },
  {
    id: "kabir", name: "Kabir", blurb: "Pair of linear equations", image: "/samples/kabir.jpg",
    t: { question_text: "Solve: x + y = 10 and x − y = 2", question_math: ["x + y = 10", "x - y = 2"], task: "solve_equation", variables: ["x", "y"], lines: ["Adding both equations", "2x = 12", "x = 6", "6 + y = 10", "y = 16"], legibility: "good", unclear: [] },
  },
];
