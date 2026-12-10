// What a member gets back after starting a face check. The address belongs to the verification
// vendor and is only good for a short time; the app opens it to run the live check.
export interface StartVerificationResponse {
  sessionUrl: string;
  expiresInSeconds: number;
}
