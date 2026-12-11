// The token from the last successful sign-in, held in memory only for now. Secure on-device
// storage arrives with the profile work; until then nothing is written to disk or logged.
export interface SessionState {
  outcome: 'member' | 'signup';
  token: string;
}

let session: SessionState | null = null;

export function setSession(next: SessionState | null): void {
  session = next;
}

export function getSession(): SessionState | null {
  return session;
}
