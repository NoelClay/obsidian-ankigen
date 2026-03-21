import { describe, it, expect, vi, beforeEach } from "vitest";
import { LlmClient } from "../llm-client";
import type { ChatMessage } from "../types";

const mockRequestUrl = vi.fn();
vi.mock("obsidian", () => ({ requestUrl: (...args: any[]) => mockRequestUrl(...args) }));

describe("LlmClient", () => {
  let client: LlmClient;

  beforeEach(() => {
    mockRequestUrl.mockReset();
    client = new LlmClient({
      endpoint: "http://localhost:8317/v1/chat/completions",
      apiKey: "test-key",
      model: "test-model",
      temperature: 0.3,
      timeout: 5000,
      debug: false,
    });
  });

  it("sends correct request format", async () => {
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: "response" } }] },
    });

    const messages: ChatMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "usr" },
    ];
    await client.chat(messages);

    expect(mockRequestUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://localhost:8317/v1/chat/completions",
        method: "POST",
      })
    );

    const body = JSON.parse(mockRequestUrl.mock.calls[0][0].body);
    expect(body.model).toBe("test-model");
    expect(body.messages).toEqual(messages);
    expect(body.temperature).toBe(0.3);
    expect(body.stream).toBe(false);
  });

  it("returns content from response", async () => {
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: '{"result":"ok"}' } }] },
    });

    const result = await client.chat([{ role: "user", content: "test" }]);
    expect(result).toBe('{"result":"ok"}');
  });

  it("throws on non-200 status", async () => {
    mockRequestUrl.mockResolvedValue({ status: 500, text: "Internal Error" });
    await expect(client.chat([{ role: "user", content: "test" }])).rejects.toThrow("LLM API error");
  });

  it("includes auth header when apiKey is set", async () => {
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: "ok" } }] },
    });

    await client.chat([{ role: "user", content: "test" }]);
    const headers = mockRequestUrl.mock.calls[0][0].headers;
    expect(headers.Authorization).toBe("Bearer test-key");
  });

  it("omits auth header when apiKey is empty", async () => {
    client = new LlmClient({
      endpoint: "http://localhost:8317/v1/chat/completions",
      apiKey: "",
      model: "",
      temperature: 0.3,
      timeout: 5000,
      debug: false,
    });
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: "ok" } }] },
    });

    await client.chat([{ role: "user", content: "test" }]);
    const headers = mockRequestUrl.mock.calls[0][0].headers;
    expect(headers.Authorization).toBeUndefined();
  });

  it("omits model field when model is empty", async () => {
    client = new LlmClient({
      endpoint: "http://localhost:8317/v1/chat/completions",
      apiKey: "",
      model: "",
      temperature: 0.3,
      timeout: 5000,
      debug: false,
    });
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: "ok" } }] },
    });

    await client.chat([{ role: "user", content: "test" }]);
    const body = JSON.parse(mockRequestUrl.mock.calls[0][0].body);
    expect(body.model).toBeUndefined();
  });

  it("throws on missing content in response", async () => {
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [] },
    });
    await expect(client.chat([{ role: "user", content: "test" }])).rejects.toThrow("missing content");
  });
});
