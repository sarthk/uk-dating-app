// Explicit consent for each kind of special category data (UK GDPR Article 9), asked separately
// and never pre-ticked. Held in memory only for now: nothing is sent or stored until the profile
// and face check work can honour it, and nothing here is ever logged.
export type ConsentKind = 'gender' | 'orientation' | 'faceCheck';

export type ConsentChoices = Record<ConsentKind, boolean>;

const NO_CONSENT: ConsentChoices = { gender: false, orientation: false, faceCheck: false };

let choices: ConsentChoices = NO_CONSENT;

export function setConsent(next: ConsentChoices): void {
  choices = { ...next };
}

export function getConsent(): ConsentChoices {
  return { ...choices };
}

export function clearConsent(): void {
  choices = NO_CONSENT;
}
