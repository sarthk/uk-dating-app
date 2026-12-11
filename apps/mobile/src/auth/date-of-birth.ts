// Turns what a member types (DD/MM/YYYY, the UK way round) into the YYYY-MM-DD the API expects.
// Whether the date is real and whether the person is 18 or over is decided by the shared
// schema and the server; this only reads the format. Returns null when it is not DD/MM/YYYY.
export function parseUkDateOfBirth(input: string): string | null {
  const match = /^\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})\s*$/.exec(input);
  if (match === null) return null;
  const [, day = '', month = '', year = ''] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}
