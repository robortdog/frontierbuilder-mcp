// Shared tokenizer: lowercase words, punctuation removed, inner apostrophes kept.
export function tokens(text) {
  return text.toLowerCase().match(/[a-z0-9]+(?:'[a-z0-9]+)*/g) ?? [];
}
