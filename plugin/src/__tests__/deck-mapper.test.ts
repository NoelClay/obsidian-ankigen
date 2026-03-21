import { describe, it, expect } from "vitest";
import { mapPathToDeck } from "../deck-mapper";

const defaultPrefixes = ["00-Inbox", "10-Projects", "20-Areas", "30-Resources", "40-Archives"];

describe("mapPathToDeck", () => {
  it("maps full PARA path to deck hierarchy", () => {
    expect(mapPathToDeck("10-Projects/ComputerScience/OS/ch05.md", defaultPrefixes, ""))
      .toBe("ComputerScience::OS::ch05");
  });

  it("strips multiple PARA prefixes from nested paths", () => {
    expect(mapPathToDeck("10-Projects/CS/algo.md", defaultPrefixes, ""))
      .toBe("CS::algo");
  });

  it("applies deck prefix", () => {
    expect(mapPathToDeck("10-Projects/CS/OS/ch05.md", defaultPrefixes, "Study"))
      .toBe("Study::CS::OS::ch05");
  });

  it("handles path without PARA prefix", () => {
    expect(mapPathToDeck("MyNotes/topic.md", defaultPrefixes, ""))
      .toBe("MyNotes::topic");
  });

  it("handles root-level file", () => {
    expect(mapPathToDeck("note.md", defaultPrefixes, ""))
      .toBe("note");
  });

  it("generates folder-level deck for folder mode", () => {
    expect(mapPathToDeck("10-Projects/ComputerScience/OS", defaultPrefixes, ""))
      .toBe("ComputerScience::OS");
  });
});
