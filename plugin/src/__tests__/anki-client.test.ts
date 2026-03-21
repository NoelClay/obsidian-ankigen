import { describe, it, expect, vi, beforeEach } from "vitest";
import { AnkiClient } from "../anki-client";

const mockRequestUrl = vi.fn();
vi.mock("obsidian", () => ({ requestUrl: (...args: any[]) => mockRequestUrl(...args) }));

describe("AnkiClient", () => {
  let client: AnkiClient;

  beforeEach(() => {
    mockRequestUrl.mockReset();
    client = new AnkiClient("http://127.0.0.1:8765");
  });

  it("invoke sends correct Anki-Connect format", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: ["Default"], error: null },
    });

    const result = await client.invoke("deckNames");
    expect(result).toEqual(["Default"]);

    const body = JSON.parse(mockRequestUrl.mock.calls[0][0].body);
    expect(body.action).toBe("deckNames");
    expect(body.version).toBe(6);
  });

  it("throws on Anki-Connect error", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: null, error: "deck not found" },
    });

    await expect(client.invoke("deckNames")).rejects.toThrow("deck not found");
  });

  it("ping returns true when connected", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: ["Default"], error: null },
    });

    expect(await client.ping()).toBe(true);
  });

  it("ping returns false on connection error", async () => {
    mockRequestUrl.mockRejectedValue(new Error("connection refused"));
    expect(await client.ping()).toBe(false);
  });

  it("createDeck sends correct params", async () => {
    mockRequestUrl.mockResolvedValue({ json: { result: 12345, error: null } });

    await client.createDeck("CS::OS::ch05");
    const body = JSON.parse(mockRequestUrl.mock.calls[0][0].body);
    expect(body.action).toBe("createDeck");
    expect(body.params.deck).toBe("CS::OS::ch05");
  });

  it("addNotes sends batch and returns results", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: [111, null, 333], error: null },
    });

    const notes = [
      { deckName: "D", modelName: "Basic", fields: { Front: "Q1", Back: "A1" }, options: { allowDuplicate: false, duplicateScope: "deck" }, tags: [] },
      { deckName: "D", modelName: "Basic", fields: { Front: "Q2", Back: "A2" }, options: { allowDuplicate: false, duplicateScope: "deck" }, tags: [] },
      { deckName: "D", modelName: "Basic", fields: { Front: "Q3", Back: "A3" }, options: { allowDuplicate: false, duplicateScope: "deck" }, tags: [] },
    ];

    const result = await client.addNotes(notes);
    expect(result.added).toBe(2);
    expect(result.skipped).toBe(1);
  });

  it("getModelNames returns model list", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: ["Basic", "Cloze", "기본"], error: null },
    });

    const models = await client.getModelNames();
    expect(models).toContain("Basic");
    expect(models).toContain("Cloze");
  });
});
