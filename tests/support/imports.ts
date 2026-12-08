/**
 * Every module a source text imports, however it is written: `from` with either quote, a
 * bare `import 'x'`, a dynamic `import('x')`, and `require('x')`. The boundary tests read
 * this, so a layer rule can't be stepped around by changing the quotes. A static import
 * can't be written with backticks, and comments here use them, so only the call forms take them.
 */
const PATTERNS = [/\bfrom\s*(['"])([^'"]+)\1/g, /\bimport\s*(['"])([^'"]+)\1/g, /\b(?:import|require)\s*\(\s*(['"`])([^'"`]+)\1/g];

export function importsIn(code: string): string[] {
  return PATTERNS.flatMap((pattern) => [...code.matchAll(pattern)].map((match) => match[2] as string));
}
