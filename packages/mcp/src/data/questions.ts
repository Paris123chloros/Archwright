import { QuestionDef } from "../types.js";

export const QUESTION_BANK: QuestionDef[] = [
  { id: "product-scope", area: "product", question: "In one or two sentences, what problem does this project solve and for whom?" },
  { id: "product-users", area: "product", question: "Who are the primary users? List the main personas or user types." },
  { id: "product-features", area: "product", question: "What are the must-have features for a first usable version?" },
  { id: "product-nongoals", area: "product", question: "What is explicitly out of scope for v1 (non-goals)?" },
  { id: "product-scale", area: "product", question: "What usage scale do you expect at launch (users, requests, data volume)?" },

  { id: "data-entities", area: "data", question: "What are the core entities or records your system stores?" },
  { id: "data-pii", area: "data", question: "Will you store personal or sensitive data (PII, payment, health)? Which kinds?" },
  { id: "data-retention", area: "data", question: "Are there retention, deletion, or export requirements for this data?" },
  { id: "data-integrity", area: "data", question: "Where does data live and what consistency guarantees do you need?" },
  { id: "data-ml", area: "data", question: "What training data do you have, and what are its quality/privacy constraints?", projectTypes: ["data-ml"] },

  { id: "arch-type", area: "architecture", question: "Is this primarily a web app, API/backend, mobile app, library, or data/ML product?" },
  { id: "arch-stack", area: "architecture", question: "Do you have a preferred tech stack (frontend, backend, database, hosting)? If not, say 'recommend one'." },
  { id: "arch-integrations", area: "architecture", question: "What external services or integrations are required (payments, auth, email, storage, AI)?" },
  { id: "arch-scale", area: "architecture", question: "Any hard performance, availability, or scaling requirements?" },
  { id: "arch-team", area: "architecture", question: "How many developers will work on this, and what is the starting budget or time constraint?" },
  { id: "arch-mobile-platforms", area: "architecture", question: "Which mobile platforms must you support (iOS, Android, both)?", projectTypes: ["mobile"] },

  { id: "sec-auth", area: "security", question: "How will users authenticate and what roles/permissions exist?" },
  { id: "sec-compliance", area: "security", question: "Which compliance regimes apply (PCI-DSS, HIPAA, GDPR, SOC 2, ISO 27001, none)?" },
  { id: "sec-threats", area: "security", question: "What are the biggest security risks or assets to protect?" },
  { id: "sec-secrets", area: "security", question: "How should secrets and API keys be managed?" },
  { id: "sec-monitoring", area: "security", question: "What logging, auditing, or monitoring is required?" },

  { id: "gov-review", area: "governance", question: "What code-review policy do you want (e.g., 1-2 reviewers, required checks)?" },
  { id: "gov-branching", area: "governance", question: "Preferred branching and release model (trunk-based, git flow, feature flags)?" },
  { id: "gov-testing", area: "governance", question: "What testing bar must changes meet before merge?" },
  { id: "gov-docs", area: "governance", question: "What documentation must stay current as the project evolves?" },

  { id: "ops-env", area: "ops", question: "Which environments do you need (local, staging, production)?" },
  { id: "ops-cicd", area: "ops", question: "How should code get deployed (platform, CI/CD tooling)?" },
  { id: "ops-observability", area: "ops", question: "What observability do you need (logs, metrics, alerts)?" },
  { id: "ops-backup", area: "ops", question: "What backup and disaster-recovery expectations do you have?" },
];
