import { createHash } from 'crypto';

// Deterministic hash used to store the current refresh token so we can compare
// (and rotate) it later. SHA-256 is fine here: the token is high-entropy, and
// we need queryable/deterministic equality (unlike salted bcrypt for passwords).
export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}
