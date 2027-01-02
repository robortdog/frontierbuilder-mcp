import { tokens } from "./tokens.js";

// True if every word of the query appears as a whole word in the text.
export function matches(query, text) {
  const have = new Set(tokens(text));
  return tokens(query).every((w) => have.has(w));
}
