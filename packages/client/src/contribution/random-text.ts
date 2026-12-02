/**
 * Random characters for the turn's optional extra randomness, so a contributor need not type any
 * (and a turn that starts on its own has some): `crypto.getRandomValues`, never `Math.random`.
 * The worker draws its own randomness either way; this text is mixed in on top.
 */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export function randomText(length = 48): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}
