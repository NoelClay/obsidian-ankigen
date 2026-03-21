import { requestUrl } from "obsidian";
import type { ChatMessage } from "./types";

export interface LlmClientConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  temperature: number;
  timeout: number;
  debug: boolean;
}

export class LlmClient {
  private config: LlmClientConfig;

  constructor(config: LlmClientConfig) {
    this.config = config;
  }

  async chat(messages: ChatMessage[]): Promise<string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.apiKey) {
      headers["Authorization"] = `Bearer ${this.config.apiKey}`;
    }

    const bodyObj: Record<string, any> = {
      messages,
      temperature: this.config.temperature,
      stream: false,
    };
    if (this.config.model) {
      bodyObj.model = this.config.model;
    }
    const body = JSON.stringify(bodyObj);

    if (this.config.debug) {
      console.log("[AnkiGen] LLM request:", { messages, model: this.config.model });
    }

    const startTime = Date.now();

    const requestPromise = requestUrl({
      url: this.config.endpoint,
      method: "POST",
      headers,
      body,
      throw: false,
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`LLM request timed out after ${this.config.timeout}ms`)), this.config.timeout)
    );

    const response = await Promise.race([requestPromise, timeoutPromise]);

    const elapsed = Date.now() - startTime;

    if (this.config.debug) {
      console.log(`[AnkiGen] LLM response (${elapsed}ms):`, response.status);
    }

    if (response.status !== 200) {
      throw new Error(
        `LLM API error (${response.status}): ${response.text?.slice(0, 200) || "unknown"}`
      );
    }

    const content = response.json?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("LLM response missing content");
    }

    if (this.config.debug) {
      console.log("[AnkiGen] LLM content:", content.slice(0, 500));
    }

    return content;
  }

  async ping(): Promise<boolean> {
    try {
      // Use /v1/models endpoint — lightweight, no LLM call, just checks server is up
      const baseUrl = this.config.endpoint.replace(/\/chat\/completions$/, "").replace(/\/v1$/, "/v1");
      const modelsUrl = baseUrl.endsWith("/v1") ? `${baseUrl}/models` : `${baseUrl.replace(/\/v1\/.*$/, "/v1/models")}`;

      const headers: Record<string, string> = {};
      if (this.config.apiKey) {
        headers["Authorization"] = `Bearer ${this.config.apiKey}`;
      }

      const response = await requestUrl({
        url: modelsUrl,
        method: "GET",
        headers,
        throw: false,
      });

      return response.status === 200;
    } catch {
      return false;
    }
  }
}
