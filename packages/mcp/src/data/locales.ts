export type Locale = "en" | "es";

export const SUPPORTED_LOCALES: Locale[] = ["en", "es"];

const ES: Record<string, string> = {
  "product-scope": "En una o dos frases, ¿qué problema resuelve este proyecto y para quién?",
  "product-users": "¿Quiénes son los usuarios principales? Enumera los perfiles o tipos de usuario.",
  "product-features": "¿Cuáles son las funciones imprescindibles para una primera versión usable?",
  "product-nongoals": "¿Qué queda explícitamente fuera del alcance de la v1 (no objetivos)?",
  "product-scale": "¿Qué escala de uso esperas al lanzamiento (usuarios, solicitudes, volumen de datos)?",
  "data-entities": "¿Cuáles son las entidades o registros principales que almacena el sistema?",
  "data-pii": "¿Almacenarás datos personales o sensibles (PII, pagos, salud)? ¿De qué tipos?",
  "data-retention": "¿Hay requisitos de retención, eliminación o exportación de estos datos?",
  "data-integrity": "¿Dónde viven los datos y qué garantías de consistencia necesitas?",
  "data-ml": "¿Qué datos de entrenamiento tienes y qué restricciones de calidad/privacidad aplican?",
  "arch-type":
    "¿Es principalmente una aplicación web, una API/backend, una app móvil, una librería o un producto de datos/ML?",
  "arch-stack":
    "¿Tienes una pila tecnológica preferida (frontend, backend, base de datos, hosting)? Si no, di 'recomienda una'.",
  "arch-integrations":
    "¿Qué servicios externos o integraciones se requieren (pagos, autenticación, correo, almacenamiento, IA)?",
  "arch-scale": "¿Hay requisitos estrictos de rendimiento, disponibilidad o escalado?",
  "arch-team": "¿Cuántos desarrolladores trabajarán en esto y cuál es el presupuesto o plazo inicial?",
  "arch-mobile-platforms": "¿Qué plataformas móviles debes soportar (iOS, Android, ambas)?",
  "sec-auth": "¿Cómo se autenticarán los usuarios y qué roles/permisos existen?",
  "sec-compliance": "¿Qué normativas aplican (PCI-DSS, HIPAA, GDPR, SOC 2, ISO 27001, ninguna)?",
  "sec-threats": "¿Cuáles son los mayores riesgos de seguridad o activos a proteger?",
  "sec-secrets": "¿Cómo se deben gestionar los secretos y las claves de API?",
  "sec-monitoring": "¿Qué registro, auditoría o monitoreo se requiere?",
  "gov-review": "¿Qué política de revisión de código quieres (p. ej., 1-2 revisores, comprobaciones obligatorias)?",
  "gov-branching": "¿Modelo de ramas y releases preferido (trunk-based, git flow, feature flags)?",
  "gov-testing": "¿Qué nivel de pruebas deben cumplir los cambios antes de fusionarse?",
  "gov-docs": "¿Qué documentación debe mantenerse actualizada a medida que evoluciona el proyecto?",
  "ops-env": "¿Qué entornos necesitas (local, staging, producción)?",
  "ops-cicd": "¿Cómo se debe desplegar el código (plataforma, herramientas de CI/CD)?",
  "ops-observability": "¿Qué observabilidad necesitas (logs, métricas, alertas)?",
  "ops-backup": "¿Qué expectativas de respaldo y recuperación ante desastres tienes?",
};

export function resolveLocale(value?: string): Locale {
  return value === "es" ? "es" : "en";
}

export function localizeQuestion(id: string, english: string, locale?: string): string {
  return resolveLocale(locale) === "es" ? (ES[id] ?? english) : english;
}
