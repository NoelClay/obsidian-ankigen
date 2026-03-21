import { requestUrl } from "obsidian";
import type { AnkiConnectNote } from "./types";

export interface AddNotesResult {
  added: number;
  skipped: number;
}

export class AnkiClient {
  private url: string;

  constructor(url: string) {
    this.url = url;
  }

  async invoke(action: string, params: Record<string, any> = {}): Promise<any> {
    const response = await requestUrl({
      url: this.url,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, version: 6, params }),
    });

    const body = response.json;
    if (body.error) {
      throw new Error(`Anki-Connect: ${body.error}`);
    }
    return body.result;
  }

  async ping(): Promise<boolean> {
    try {
      await this.invoke("deckNames");
      return true;
    } catch {
      return false;
    }
  }

  async getModelNames(): Promise<string[]> {
    return await this.invoke("modelNames");
  }

  async createDeck(deckName: string): Promise<number> {
    return await this.invoke("createDeck", { deck: deckName });
  }

  async addNotes(notes: AnkiConnectNote[]): Promise<AddNotesResult> {
    const result: (number | null)[] = await this.invoke("addNotes", { notes });
    const added = result.filter((id) => id !== null).length;
    const skipped = result.length - added;
    return { added, skipped };
  }
}
