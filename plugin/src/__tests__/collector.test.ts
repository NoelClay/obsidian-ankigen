import { describe, it, expect } from "vitest";
import { stripFrontmatter } from "../collector";

describe("stripFrontmatter", () => {
  it("strips YAML frontmatter from start", () => {
    const input = "---\ntitle: test\ntags: [a]\n---\n# Content here";
    expect(stripFrontmatter(input)).toBe("# Content here");
  });

  it("returns content unchanged when no frontmatter", () => {
    expect(stripFrontmatter("# Just content")).toBe("# Just content");
  });

  it("handles empty content after frontmatter", () => {
    expect(stripFrontmatter("---\ntitle: x\n---\n")).toBe("");
  });

  it("handles empty input", () => {
    expect(stripFrontmatter("")).toBe("");
  });

  it("preserves --- inside content (not at start)", () => {
    const input = "# Title\n---\nsome text";
    expect(stripFrontmatter(input)).toBe("# Title\n---\nsome text");
  });
});
