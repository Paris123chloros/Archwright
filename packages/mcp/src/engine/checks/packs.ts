import { ConformanceCheck } from "./types.js";

const REACT_PACK = "react-ts";
const ANDROID_FIREBASE_PACK = "android-firebase";

function hasAnyFile(files: string[], patterns: RegExp[]): boolean {
  return files.some((file) => patterns.some((pattern) => pattern.test(file)));
}

/**
 * Opt-in packs. A pack runs when its archetype is detected, or when the user
 * forces it with `conformancePacks` in `.archwright/config.json`.
 */
export const PACK_CHECKS: ConformanceCheck[] = [
  {
    id: "react-build",
    title: "React app has a build script",
    area: "ops",
    severity: "warn",
    pack: REACT_PACK,
    applies: (facts) => facts.archetypes.includes(REACT_PACK),
    run: (ctx) =>
      (ctx.facts.packageScripts.build ?? "").trim().length > 0
        ? { status: "pass", message: "A build script is defined." }
        : { status: "warn", message: "No build script in package.json; add one for production builds." },
  },
  {
    id: "react-test-runner",
    title: "React app has a test runner",
    area: "governance",
    severity: "warn",
    pack: REACT_PACK,
    applies: (facts) => facts.archetypes.includes(REACT_PACK),
    run: (ctx) =>
      ctx.facts.hasTests
        ? { status: "pass", message: "A test runner or test files were found." }
        : { status: "warn", message: "No test runner or test files found for the React app." },
  },
  {
    id: "react-lint",
    title: "React app has a lint configuration",
    area: "governance",
    severity: "warn",
    pack: REACT_PACK,
    applies: (facts) => facts.archetypes.includes(REACT_PACK),
    run: (ctx) => {
      const hasScript = (ctx.facts.packageScripts.lint ?? "").trim().length > 0;
      const hasConfig = hasAnyFile(ctx.files, [
        /(^|\/)\.eslintrc(\.(js|cjs|mjs|json|ya?ml))?$/i,
        /(^|\/)eslint\.config\.(js|cjs|mjs|ts)$/i,
        /(^|\/)\.prettierrc(\.(js|cjs|mjs|json|ya?ml))?$/i,
        /(^|\/)prettier\.config\.(js|cjs|mjs|ts)$/i,
      ]);
      if (hasScript || hasConfig) return { status: "pass", message: "Lint configuration or script found." };
      return { status: "warn", message: "No lint configuration or script found." };
    },
  },
  {
    id: "firebase-rules",
    title: "Firebase access rules are present",
    area: "security",
    severity: "warn",
    pack: ANDROID_FIREBASE_PACK,
    applies: (facts) => facts.archetypes.includes("android") && facts.archetypes.includes("firebase"),
    run: (ctx) =>
      hasAnyFile(ctx.files, [/(^|\/)firestore\.rules$/i, /(^|\/)storage\.rules$/i])
        ? { status: "pass", message: "Firestore or Storage rules found." }
        : { status: "warn", message: "No firestore.rules or storage.rules found; data access may be unrestricted." },
  },
  {
    id: "firebase-config",
    title: "Firebase project configuration is present",
    area: "ops",
    severity: "warn",
    pack: ANDROID_FIREBASE_PACK,
    applies: (facts) => facts.archetypes.includes("android") && facts.archetypes.includes("firebase"),
    run: (ctx) =>
      ctx.files.includes("firebase.json")
        ? { status: "pass", message: "firebase.json found." }
        : { status: "warn", message: "No firebase.json found; deploys and emulators may be undocumented." },
  },
  {
    id: "google-services",
    title: "Android Firebase has a client configuration",
    area: "ops",
    severity: "warn",
    pack: ANDROID_FIREBASE_PACK,
    applies: (facts) => facts.archetypes.includes("android") && facts.archetypes.includes("firebase"),
    run: (ctx) =>
      hasAnyFile(ctx.files, [/(^|\/)google-services\.json$/i])
        ? { status: "pass", message: "google-services.json found." }
        : { status: "warn", message: "No google-services.json found; the Android Firebase client may not build." },
  },
];
