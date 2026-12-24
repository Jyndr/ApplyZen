import { normalizeText, type DetectedField, type FieldStatus, type CanonicalField } from '../../src/core/questions/field-classifier';
export function evaluateFieldAccuracy(
  predictions: DetectedField[],
  expected: Record<string, { status: FieldStatus; canonical?: CanonicalField }>
): { correct: number; total: number; accuracy: number; mismatches: string[] } {
  const entries = Object.entries(expected);
  const mismatches: string[] = [];
  let correct = 0;
  for (const [label, target] of entries) {
    const match = predictions.find(f => normalizeText(f.label).toLowerCase() === label.toLowerCase());
    if (!match) {
      mismatches.push(`Missing field "${label}"`);
      continue;
    }
    const ok = match.status === target.status && (target.canonical === undefined || match.canonical === target.canonical);
    if (ok) correct++;
    else mismatches.push(`"${label}": got (${match.status}, ${match.canonical ?? 'none'}), expected (${target.status}, ${target.canonical ?? 'none'})`);
  }
  return { correct, total: entries.length, accuracy: entries.length ? correct / entries.length : 1, mismatches };
}
