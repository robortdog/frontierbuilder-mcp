import { tokens } from "./tokens.js";

export function countWords(text) {
  return tokens(text).length;
}

export function uniqueWords(text) {
  return new Set(tokens(text)).size;
}
