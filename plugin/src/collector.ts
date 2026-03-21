import { App, TFile, TFolder } from "obsidian";
import type { NoteInput } from "./types";

const FRONTMATTER_REGEX = /^---\n[\s\S]*?\n---\n?/;

export function stripFrontmatter(content: string): string {
  return content.replace(FRONTMATTER_REGEX, "").trim();
}

export class NoteCollector {
  private app: App;

  constructor(app: App) {
    this.app = app;
  }

  async collectActiveNote(): Promise<NoteInput[]> {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") return [];
    return [await this.readNote(file)];
  }

  async collectFolder(folder: TFolder): Promise<NoteInput[]> {
    const notes: NoteInput[] = [];
    for (const child of folder.children) {
      if (child instanceof TFile && child.extension === "md") {
        notes.push(await this.readNote(child));
      } else if (child instanceof TFolder) {
        notes.push(...(await this.collectFolder(child)));
      }
    }
    return notes;
  }

  async collectFiles(files: TFile[]): Promise<NoteInput[]> {
    return Promise.all(files.map((f) => this.readNote(f)));
  }

  private async readNote(file: TFile): Promise<NoteInput> {
    const raw = await this.app.vault.read(file);
    return {
      path: file.path,
      content: stripFrontmatter(raw),
      basename: file.basename,
    };
  }
}
