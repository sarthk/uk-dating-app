// The number being signed in, held in memory only between the phone and code screens. It is
// kept out of route parameters so it cannot end up in a URL, a navigation log or saved state.
let pendingPhone: string | null = null;

export function setPendingPhone(phone: string | null): void {
  pendingPhone = phone;
}

export function getPendingPhone(): string | null {
  return pendingPhone;
}
