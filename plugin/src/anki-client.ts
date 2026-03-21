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

  async ensureAnkiGenModels(): Promise<void> {
    const models = await this.getModelNames();

    const SHARED_CSS = `.card {
  font-family: 'Noto Sans KR', 'Segoe UI', 'SF Pro', system-ui, sans-serif;
  font-size: 18px;
  text-align: center;
  color: #1a1a1a;
  background: #fafafa;
  line-height: 1.6;
  max-width: 700px;
  margin: 0 auto;
  padding: 1em;
}
.nightMode .card { background: #1e1e1e; color: #e0e0e0; }
.question { font-size: 22px; font-weight: 600; margin: 0.8em 0; color: #1565c0; }
.nightMode .question { color: #64b5f6; }
.hint-section { margin-top: 1.2em; font-size: 15px; color: #888; }
.answer { font-size: 18px; text-align: left; margin: 0.8em 0; }
.explanation {
  margin-top: 0.8em; padding: 0.8em; text-align: left; font-size: 15px;
  background: #e3f2fd; border-left: 4px solid #1976d2; border-radius: 4px;
}
.nightMode .explanation { background: #1a2a3a; border-color: #42a5f5; }
.context {
  margin-top: 0.6em; padding: 0.6em; text-align: left; font-size: 14px;
  background: #e8f5e9; border-left: 4px solid #43a047; border-radius: 4px; color: #555;
}
.nightMode .context { background: #1a2e1a; border-color: #66bb6a; color: #aaa; }
.source { margin-top: 0.6em; font-size: 12px; color: #999; }
.difficulty { display: inline-block; padding: 2px 10px; border-radius: 12px; font-size: 11px; font-weight: 600; margin-top: 0.4em; }
.diff-basic { background: #e8f5e9; color: #2e7d32; }
.diff-intermediate { background: #fff3e0; color: #e65100; }
.diff-advanced { background: #fce4ec; color: #c62828; }
.cloze { font-weight: bold; color: #1976d2; }
.nightMode .cloze { color: #64b5f6; }`;

    if (!models.includes("AnkiGen-Socratic")) {
      await this.invoke("createModel", {
        modelName: "AnkiGen-Socratic",
        inOrderFields: ["Question", "Hint", "Answer", "Explanation", "Context", "Source", "Difficulty"],
        isCloze: false,
        css: SHARED_CSS,
        cardTemplates: [{
          Name: "Socratic Card",
          Front: `<div class="question">{{Question}}</div>
{{#Hint}}<div class="hint-section">💡 {{hint:Hint}}</div>{{/Hint}}`,
          Back: `{{FrontSide}}
<hr id=answer>
<div class="answer">{{Answer}}</div>
{{#Explanation}}<div class="explanation"><b>Why?</b><br>{{Explanation}}</div>{{/Explanation}}
{{#Context}}<div class="context"><b>Connects to:</b><br>{{Context}}</div>{{/Context}}
{{#Source}}<div class="source">📖 {{Source}}</div>{{/Source}}
{{#Difficulty}}<span class="difficulty diff-{{Difficulty}}">{{Difficulty}}</span>{{/Difficulty}}`
        }],
      });
    }

    if (!models.includes("AnkiGen-Cloze")) {
      await this.invoke("createModel", {
        modelName: "AnkiGen-Cloze",
        inOrderFields: ["Text", "Hint", "Extra", "Explanation", "Context", "Source", "Difficulty"],
        isCloze: true,
        css: SHARED_CSS,
        cardTemplates: [{
          Name: "Cloze Card",
          Front: `<div>{{cloze:Text}}</div>
{{#Hint}}<div class="hint-section">💡 {{hint:Hint}}</div>{{/Hint}}`,
          Back: `<div>{{cloze:Text}}</div>
{{#Extra}}<div class="explanation">{{Extra}}</div>{{/Extra}}
{{#Explanation}}<div class="explanation"><b>Why?</b><br>{{Explanation}}</div>{{/Explanation}}
{{#Context}}<div class="context"><b>Connects to:</b><br>{{Context}}</div>{{/Context}}
{{#Source}}<div class="source">📖 {{Source}}</div>{{/Source}}
{{#Difficulty}}<span class="difficulty diff-{{Difficulty}}">{{Difficulty}}</span>{{/Difficulty}}`
        }],
      });
    }
  }
}
