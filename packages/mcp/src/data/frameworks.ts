import { AreaId, Priority, Spec } from "../types.js";

export interface Control {
  id: string;
  title: string;
  area: AreaId;
  priority: Priority;
  source: string;
  description: string;
  when?: (spec: Spec) => boolean;
}

function mentions(spec: Spec, token: string): boolean {
  const t = token.toLowerCase();
  const haystack = [spec.project.description, ...spec.compliance].join(" ").toLowerCase();
  return haystack.includes(t);
}

export const CONTROLS: Control[] = [
  {
    id: "OWASP-A01",
    title: "Broken Access Control",
    area: "security",
    priority: "high",
    source: "OWASP Top 10:2021 A01",
    description: "Deny by default, enforce least privilege, and centralize authorization checks.",
    when: () => true,
  },
  {
    id: "OWASP-A02",
    title: "Cryptographic Failures",
    area: "security",
    priority: "high",
    source: "OWASP Top 10:2021 A02",
    description: "Encrypt data in transit (TLS 1.2+) and at rest (AES-256) for sensitive data.",
    when: () => true,
  },
  {
    id: "OWASP-A03",
    title: "Injection",
    area: "security",
    priority: "high",
    source: "OWASP Top 10:2021 A03",
    description: "Use parameterized queries and validate/encode all input.",
    when: () => true,
  },
  {
    id: "OWASP-A05",
    title: "Security Misconfiguration",
    area: "security",
    priority: "high",
    source: "OWASP Top 10:2021 A05",
    description: "Harden defaults, disable unused features, and set security headers (CSP, HSTS).",
    when: () => true,
  },
  {
    id: "OWASP-A07",
    title: "Identification and Authentication Failures",
    area: "security",
    priority: "high",
    source: "OWASP Top 10:2021 A07",
    description: "Use MFA, strong password hashing (argon2/bcrypt), and secure session handling.",
    when: () => true,
  },
  {
    id: "PCI-6.5",
    title: "Protect Cardholder Data",
    area: "security",
    priority: "critical",
    source: "PCI-DSS 6.5",
    description: "Encrypt cardholder data, never store sensitive authentication data, and segment networks.",
    when: (s) => mentions(s, "pci") || mentions(s, "payment"),
  },
  {
    id: "HIPAA-SEC",
    title: "PHI Safeguards",
    area: "security",
    priority: "critical",
    source: "HIPAA Security Rule",
    description: "Enforce access controls, audit logging, and encryption for protected health information.",
    when: (s) => mentions(s, "hipaa") || mentions(s, "health"),
  },
  {
    id: "GDPR-32",
    title: "Security of Processing",
    area: "security",
    priority: "high",
    source: "GDPR Art. 32",
    description:
      "Apply appropriate technical measures including pseudonymization and access control for personal data.",
    when: (s) => mentions(s, "gdpr") || mentions(s, "privacy"),
  },
];

export function applicableControls(spec: Spec): Control[] {
  return CONTROLS.filter((c) => !c.when || c.when(spec));
}
