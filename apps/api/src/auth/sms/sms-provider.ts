// Every SMS vendor sits behind this interface (CLAUDE.md: no real vendors wired in dev or tests).
// A real adapter can be added later; it must never log the number or the message.
export const SMS_PROVIDER = Symbol('SMS_PROVIDER');

export interface SmsProvider {
  // `to` is a phone number in E.164 form, for example +447700900123.
  send(to: string, body: string): Promise<void>;
}
