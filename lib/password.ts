import bcrypt from "bcryptjs";

const SALT_ROUNDS = 12;

export function hashPassword(plaintext: string): Promise<string> {
  return bcrypt.hash(plaintext, SALT_ROUNDS);
}

export function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plaintext, hash);
}

// Plassholder i AdminUser.passord for en invitert bruker som ikke har valgt passord.
// Er aldri en gyldig bcrypt-hash, så ingen passord kan matche den.
export const PASSORD_IKKE_SATT = "!invitert";

export function harBrukeligPassord(hash: string): boolean {
  return hash.startsWith("$2");
}
