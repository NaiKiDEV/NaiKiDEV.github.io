const WORD = /[\w$]/;

function isWord(char: string | undefined): boolean {
  return char !== undefined && WORD.test(char);
}

export function tokenStarts(text: string, term: string): number[] {
  const found: number[] = [];
  if (term.trim() === "") return found;
  const head = isWord(term[0]);
  const tail = isWord(term.at(-1));
  for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + 1)) {
    const end = at + term.length;
    if (head && isWord(text[at - 1])) continue;
    if (tail && isWord(text[end])) continue;
    found.push(at);
  }
  return found;
}

export function hasToken(text: string, term: string): boolean {
  return tokenStarts(text, term).length > 0;
}
