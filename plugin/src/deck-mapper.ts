export function mapPathToDeck(
  filePath: string,
  stripPrefixes: string[],
  deckPrefix: string
): string {
  let cleaned = filePath.replace(/\.md$/, "");
  let segments = cleaned.split("/");

  if (segments.length > 0) {
    for (const prefix of stripPrefixes) {
      if (segments[0] === prefix) {
        segments = segments.slice(1);
        break;
      }
    }
  }

  let deck = segments.join("::");

  if (deckPrefix) {
    deck = `${deckPrefix}::${deck}`;
  }

  return deck;
}
