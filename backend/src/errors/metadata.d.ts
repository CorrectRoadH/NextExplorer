// Errors crossing filesystem, command and HTTP boundaries.
export {};
declare global {
  interface Error {
    status?: number;
    code?: string;
    exitCode?: number;
    stderr?: string;
    until?: number;
  }
}
