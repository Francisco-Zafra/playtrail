// Lo mínimo de node:fs que usan las pruebas (sin añadir @types/node al proyecto).
declare module 'node:fs' {
  export function existsSync(path: string): boolean;
  export function readFileSync(path: string, encoding: 'utf8'): string;
}
