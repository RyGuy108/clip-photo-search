export type TokenizerData = {
  encoder: Record<string, number>;
  merges: [string, string][];
  sotTokenId: number;
  eotTokenId: number;
  contextLength: number;
};

const tokenPattern = /<start_of_text>|<end_of_text>|'s|'t|'re|'ve|'m|'ll|'d|\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/giu;

export class ClipTokenizer {
  private readonly byteEncoder = bytesToUnicode();
  private readonly ranks: Map<string, number>;
  private readonly cache = new Map<string, string>();

  constructor(private readonly data: TokenizerData) {
    this.ranks = new Map(data.merges.map((pair, index) => [pairKey(pair[0], pair[1]), index]));
  }

  encode(text: string): Int32Array {
    const tokenIds = [this.data.sotTokenId];
    const cleaned = cleanText(text);
    for (const token of cleaned.match(tokenPattern) ?? []) {
      const encodedBytes = Array.from(new TextEncoder().encode(token))
        .map((value) => this.byteEncoder[value])
        .join('');
      for (const piece of this.bpe(encodedBytes).split(' ')) {
        const tokenId = this.data.encoder[piece];
        if (tokenId !== undefined) tokenIds.push(tokenId);
      }
    }
    tokenIds.splice(this.data.contextLength - 1);
    tokenIds.push(this.data.eotTokenId);
    while (tokenIds.length < this.data.contextLength) tokenIds.push(0);
    return Int32Array.from(tokenIds);
  }

  private bpe(token: string): string {
    const cached = this.cache.get(token);
    if (cached) return cached;
    let word = [...token];
    if (word.length === 1) return `${word[0]}</w>`;
    const lastCharacter = word.pop();
    if (!lastCharacter) return '';
    word.push(`${lastCharacter}</w>`);

    while (true) {
      const pairs = adjacentPairs(word);
      let best: [string, string] | undefined;
      let bestRank = Number.POSITIVE_INFINITY;
      for (const pair of pairs) {
        const rank = this.ranks.get(pairKey(pair[0], pair[1]));
        if (rank !== undefined && rank < bestRank) {
          best = pair;
          bestRank = rank;
        }
      }
      if (!best) break;
      const merged: string[] = [];
      for (let index = 0; index < word.length; index += 1) {
        if (word[index] === best[0] && word[index + 1] === best[1]) {
          merged.push(best[0] + best[1]);
          index += 1;
        } else {
          merged.push(word[index] ?? '');
        }
      }
      word = merged;
      if (word.length === 1) break;
    }
    const output = word.join(' ');
    this.cache.set(token, output);
    return output;
  }
}

function adjacentPairs(word: string[]): [string, string][] {
  const pairs: [string, string][] = [];
  for (let index = 0; index < word.length - 1; index += 1) {
    pairs.push([word[index] ?? '', word[index + 1] ?? '']);
  }
  return pairs;
}

function pairKey(left: string, right: string): string {
  return `${left}\u0000${right}`;
}

function cleanText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/&amp;/giu, '&')
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase();
}

function bytesToUnicode(): string[] {
  const values = [
    ...range(33, 126),
    ...range(161, 172),
    ...range(174, 255),
  ];
  const unicodeValues = [...values];
  let extra = 0;
  for (let value = 0; value < 256; value += 1) {
    if (!values.includes(value)) {
      values.push(value);
      unicodeValues.push(256 + extra);
      extra += 1;
    }
  }
  const output: string[] = Array.from({ length: 256 });
  values.forEach((value, index) => {
    output[value] = String.fromCodePoint(unicodeValues[index] ?? 0);
  });
  return output;
}

function range(start: number, end: number): number[] {
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}
