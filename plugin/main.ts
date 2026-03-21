import { Plugin, Notice, TFolder, TFile, Modal, App, Setting, addIcon } from "obsidian";
import { AnkiGenSettingTab } from "./src/settings";

// Custom AnkiGen icon: flashcard with lightning bolt (brain + auto-generation)
const ANKIGEN_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">
  <!-- Card stack (back) -->
  <rect x="22" y="12" width="58" height="72" rx="6" opacity="0.3"/>
  <!-- Card (front) -->
  <rect x="14" y="20" width="58" height="72" rx="6" fill="currentColor" opacity="0.08"/>
  <rect x="14" y="20" width="58" height="72" rx="6"/>
  <!-- Divider line on card -->
  <line x1="24" y1="52" x2="62" y2="52" opacity="0.4"/>
  <!-- Lightning bolt (auto-gen symbol) -->
  <polyline points="60,28 50,50 62,50 48,78" stroke-width="7" fill="none"/>
</svg>`;
import { NoteCollector } from "./src/collector";
import { mapPathToDeck } from "./src/deck-mapper";
import { decideStrategy } from "./src/token-estimator";
import { LlmClient } from "./src/llm-client";
import { PromptBuilder } from "./src/prompt-builder";
import { parseCardsFromLLM, toAnkiNotes } from "./src/card-parser";
import { AnkiClient } from "./src/anki-client";
import { ConceptMapSchema, DEFAULT_SETTINGS, type AnkiGenSettings, type AnkiConnectNote, type NoteInput } from "./src/types";

// --- Multi-select modal for choosing notes (checkbox-based) ---
class NoteSelectModal extends Modal {
  private files: TFile[];
  private selected: Set<TFile> = new Set();
  private onSubmit: (files: TFile[]) => void;

  constructor(app: App, files: TFile[], onSubmit: (files: TFile[]) => void) {
    super(app);
    this.files = files;
    this.onSubmit = onSubmit;
  }

  onOpen() {
    this.contentEl.createEl("h3", { text: "Select notes for card generation" });

    const listEl = this.contentEl.createDiv({ cls: "ankigen-note-list" });
    for (const file of this.files) {
      const row = listEl.createDiv({ cls: "ankigen-note-row" });
      const cb = row.createEl("input", { type: "checkbox" }) as HTMLInputElement;
      row.createEl("span", { text: " " + file.path });
      cb.addEventListener("change", () => {
        if (cb.checked) this.selected.add(file);
        else this.selected.delete(file);
      });
    }

    new Setting(this.contentEl)
      .addButton((btn) =>
        btn.setButtonText("Generate").setCta().onClick(() => {
          this.close();
          if (this.selected.size > 0) this.onSubmit([...this.selected]);
          else new Notice("No notes selected");
        })
      )
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => this.close())
      );
  }

  onClose() { this.contentEl.empty(); }
}

// --- Progress modal for individual+synthesis mode ---
class ProgressModal extends Modal {
  private messageEl!: HTMLElement;
  private cancelled = false;

  onOpen() {
    this.contentEl.createEl("h3", { text: "AnkiGen" });
    this.messageEl = this.contentEl.createEl("p", { text: "Starting..." });
    new Setting(this.contentEl).addButton((btn) =>
      btn.setButtonText("Cancel").onClick(() => { this.cancelled = true; })
    );
  }

  setMessage(msg: string) { if (this.messageEl) this.messageEl.setText(msg); }
  isCancelled(): boolean { return this.cancelled; }

  onClose() { this.cancelled = true; }
}

function showError(msg: string) {
  const full = `AnkiGen Error: ${msg}`;
  console.error(`[AnkiGen]`, full);
  new Notice(full, 15000); // 15 seconds so user can read it
}

export default class AnkiGenPlugin extends Plugin {
  settings: AnkiGenSettings = DEFAULT_SETTINGS;
  private statusBarEl: HTMLElement | null = null;
  private healthCheckInterval: number | null = null;

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new AnkiGenSettingTab(this.app, this));

    // Register custom icon
    addIcon("ankigen", ANKIGEN_ICON);

    // --- Status bar health check ---
    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("ankigen-status");
    await this.runHealthCheck();
    // Check every 30 seconds
    this.healthCheckInterval = window.setInterval(() => this.runHealthCheck(), 30000);
    this.registerInterval(this.healthCheckInterval);
    // Click status bar to force re-check
    this.statusBarEl.addEventListener("click", () => this.runHealthCheck());

    // Ribbon button: generate from current note
    this.addRibbonIcon("ankigen", "AnkiGen: Generate cards", async () => {
      await this.generateFromActiveNote();
    });

    // Command: generate from current note
    this.addCommand({
      id: "generate-current-note",
      name: "Generate Anki cards from current note",
      callback: () => this.generateFromActiveNote(),
    });

    // Command: generate from folder
    this.addCommand({
      id: "generate-folder",
      name: "Generate Anki cards from folder",
      callback: () => this.generateFromFolder(),
    });

    // Command: generate from selected notes
    this.addCommand({
      id: "generate-multi",
      name: "Generate Anki cards from selected notes",
      callback: () => this.generateFromMultiSelect(),
    });

    // Command: health check
    this.addCommand({
      id: "health-check",
      name: "AnkiGen: Check service status",
      callback: () => this.runHealthCheck(true),
    });

    // File explorer context menu
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFolder) {
          menu.addItem((item) =>
            item.setTitle("AnkiGen: Generate cards from folder")
              .setIcon("ankigen")
              .onClick(() => this.runPipeline(undefined, file))
          );
        } else if (file instanceof TFile && file.extension === "md") {
          menu.addItem((item) =>
            item.setTitle("AnkiGen: Generate cards")
              .setIcon("ankigen")
              .onClick(() => this.runPipeline([file]))
          );
        }
      })
    );
  }

  private async runHealthCheck(verbose = false) {
    if (!this.statusBarEl) return;

    const s = this.settings;
    const ankiClient = new AnkiClient(s.ankiConnectUrl);
    const llmClient = new LlmClient({
      endpoint: s.llmEndpoint,
      apiKey: s.llmApiKey,
      model: s.llmModel,
      temperature: s.llmTemperature,
      timeout: 5000, // short timeout for health check
      debug: false,
    });

    const ankiOk = await ankiClient.ping();
    const llmOk = await llmClient.ping();

    if (ankiOk && llmOk) {
      this.statusBarEl.setText("AnkiGen: ✓ Ready");
      this.statusBarEl.style.color = "";
      if (verbose) new Notice("AnkiGen: All services connected", 5000);
    } else {
      const issues: string[] = [];
      if (!ankiOk) issues.push("Anki");
      if (!llmOk) issues.push("LLM");
      this.statusBarEl.setText(`AnkiGen: ✗ ${issues.join(" + ")} offline`);
      this.statusBarEl.style.color = "var(--text-error)";
      if (verbose) {
        showError(`Services offline: ${issues.join(", ")}. Check that Anki and CLIProxyAPI are running.`);
      }
    }
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  private async generateFromActiveNote() {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      new Notice("No active markdown note");
      return;
    }
    await this.runPipeline([file]);
  }

  private async generateFromFolder() {
    const file = this.app.workspace.getActiveFile();
    const folder = file?.parent;
    if (!folder) {
      new Notice("No active folder");
      return;
    }
    await this.runPipeline(undefined, folder);
  }

  private async generateFromMultiSelect() {
    const allFiles = this.app.vault.getMarkdownFiles();
    new NoteSelectModal(this.app, allFiles, async (files) => {
      if (files.length > 0) {
        await this.runPipeline(files);
      }
    }).open();
  }

  private async runPipeline(files?: TFile[], folder?: TFolder) {
    const s = this.settings;
    const collector = new NoteCollector(this.app);
    const ankiClient = new AnkiClient(s.ankiConnectUrl);
    const llmClient = new LlmClient({
      endpoint: s.llmEndpoint,
      apiKey: s.llmApiKey,
      model: s.llmModel,
      temperature: s.llmTemperature,
      timeout: s.llmTimeout,
      debug: s.debugMode,
    });
    const promptBuilder = new PromptBuilder(s.customSystemPrompt);

    // --- Immediate feedback on click ---
    const statusNotice = new Notice("AnkiGen: Connecting...", 0);

    try {
      // --- Pre-flight checks ---
      if (!(await ankiClient.ping())) {
        statusNotice.hide();
        showError("Anki is not running or Anki-Connect is not installed");
        return;
      }

      statusNotice.setMessage("AnkiGen: Checking LLM server...");
      if (!(await llmClient.ping())) {
        statusNotice.hide();
        showError(`LLM server (${s.llmEndpoint}) is not reachable`);
        return;
      }

      statusNotice.setMessage("AnkiGen: Verifying Anki note types...");
      try {
        const models = await ankiClient.getModelNames();
        if (!models.includes(s.basicModelName)) {
          statusNotice.hide();
          showError(`Anki note type "${s.basicModelName}" not found. Check settings.`);
          return;
        }
        if (!models.includes(s.clozeModelName)) {
          statusNotice.hide();
          showError(`Anki note type "${s.clozeModelName}" not found. Check settings.`);
          return;
        }
      } catch (e) {
        statusNotice.hide();
        showError(`Anki-Connect: ${e}`);
        return;
      }

      // --- Collect notes ---
      statusNotice.setMessage("AnkiGen: Collecting notes...");
      let notes: NoteInput[];
      if (folder) {
        notes = await collector.collectFolder(folder);
      } else if (files) {
        notes = await collector.collectFiles(files);
      } else {
        notes = await collector.collectActiveNote();
      }

      if (notes.length === 0 || notes.every((n) => !n.content.trim())) {
        statusNotice.hide();
        showError("No content to process");
        return;
      }

      statusNotice.setMessage(`AnkiGen: ${notes.length} note(s) collected`);

      // --- Determine deck name ---
      const deckPath = folder ? folder.path : notes[0].path;
      const deckName = mapPathToDeck(deckPath, s.stripPrefixes, s.deckPrefix);

      // --- Determine strategy ---
      const strategy = decideStrategy(notes, s.maxContextTokens);

      // --- Execute pipeline ---
      let allAnkiNotes: AnkiConnectNote[] = [];

      if (strategy === "batch") {
        statusNotice.setMessage("AnkiGen: Stage 1 — Analyzing notes...");
        try {
          allAnkiNotes = await this.runBatch(notes, deckName, llmClient, promptBuilder, statusNotice);
        } catch (e) {
          statusNotice.hide();
          showError(e instanceof Error ? e.message : String(e));
          return;
        }
      } else {
        statusNotice.hide(); // Switch to modal for individual mode
        const modal = new ProgressModal(this.app);
        modal.open();
        try {
          allAnkiNotes = await this.runIndividual(notes, deckName, llmClient, promptBuilder, modal);
        } catch (e) {
          showError(e instanceof Error ? e.message : String(e));
          return;
        } finally {
          modal.close();
        }
      }

      if (allAnkiNotes.length === 0) {
        statusNotice.hide();
        new Notice("No cards generated");
        return;
      }

      // --- Send to Anki ---
      statusNotice.setMessage(`AnkiGen: Sending ${allAnkiNotes.length} cards to Anki...`);
      await ankiClient.createDeck(deckName);
      const result = await ankiClient.addNotes(allAnkiNotes);
      statusNotice.hide();
      new Notice(`AnkiGen: Done! ${result.added} cards added, ${result.skipped} skipped → ${deckName}`);
    } catch (e) {
      statusNotice.hide();
      showError(e instanceof Error ? e.message : String(e));
    }
  }

  private async runBatch(
    notes: NoteInput[],
    deckName: string,
    llm: LlmClient,
    pb: PromptBuilder,
    notice: Notice
  ): Promise<AnkiConnectNote[]> {
    // Stage 1: analysis (with 1 retry per spec)
    notice.setMessage("Stage 1: Analyzing notes...");
    const stage1Msgs = pb.buildAnalysisMessages(notes);
    let conceptMapJson: string = "";
    let stage1Success = false;
    for (let attempt = 0; attempt < 2 && !stage1Success; attempt++) {
      try {
        const raw = await llm.chat(stage1Msgs);
        ConceptMapSchema.parse(JSON.parse(raw));
        conceptMapJson = raw;
        stage1Success = true;
      } catch {
        if (attempt === 0) notice.setMessage("Stage 1: Retrying analysis...");
      }
    }
    if (!stage1Success) {
      // Fallback: skip Stage 1, send raw content to Stage 2
      conceptMapJson = notes.map((n) => n.content).join("\n\n");
    }

    // Stage 2: generation (with 1 retry on parse failure per spec)
    notice.setMessage("Stage 2: Generating cards...");
    let cards: any[] = [];
    let dropped = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const stage2Msgs = pb.buildGenerationMessages(conceptMapJson);
      const cardsRaw = await llm.chat(stage2Msgs);
      const result = parseCardsFromLLM(cardsRaw);
      if (!result.parseError || attempt === 1) {
        cards = result.cards;
        dropped = result.dropped;
        break;
      }
      notice.setMessage("Stage 2: Parse error, retrying...");
    }

    if (dropped > 0) {
      new Notice(`${dropped} malformed cards dropped`);
    }

    const sourceBasename = notes.length === 1 ? notes[0].basename : deckName.split("::").pop() || "multi";
    return toAnkiNotes(cards, deckName, this.settings.basicModelName, this.settings.clozeModelName, sourceBasename);
  }

  private async runIndividual(
    notes: NoteInput[],
    deckName: string,
    llm: LlmClient,
    pb: PromptBuilder,
    modal: ProgressModal
  ): Promise<AnkiConnectNote[]> {
    const allAnkiNotes: AnkiConnectNote[] = [];
    const allConceptMaps: string[] = [];

    for (let i = 0; i < notes.length; i++) {
      if (modal.isCancelled()) {
        new Notice(`Cancelled after ${i}/${notes.length} notes`);
        break;
      }

      const note = notes[i];
      modal.setMessage(`Processing ${i + 1}/${notes.length}: ${note.basename}`);

      // Stage 1 (with 1 retry per spec)
      let conceptMapJson: string = note.content;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const raw = await llm.chat(pb.buildAnalysisMessages([note]));
          ConceptMapSchema.parse(JSON.parse(raw));
          conceptMapJson = raw;
          break;
        } catch {
          if (attempt === 1) conceptMapJson = note.content; // fallback
        }
      }
      allConceptMaps.push(conceptMapJson);

      // Stage 2 (with 1 retry on parse failure)
      let cards: any[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        const cardsRaw = await llm.chat(pb.buildGenerationMessages(conceptMapJson));
        const result = parseCardsFromLLM(cardsRaw);
        if (!result.parseError || attempt === 1) {
          cards = result.cards;
          break;
        }
      }

      const noteDeck = mapPathToDeck(note.path, this.settings.stripPrefixes, this.settings.deckPrefix);
      allAnkiNotes.push(
        ...toAnkiNotes(cards, noteDeck, this.settings.basicModelName, this.settings.clozeModelName, note.basename)
      );
    }

    // Cross-link cards
    if (this.settings.generateCrossLinks && allConceptMaps.length > 1 && !modal.isCancelled()) {
      modal.setMessage("Generating cross-link cards...");
      try {
        const crossRaw = await llm.chat(pb.buildCrossLinkMessages(allConceptMaps));
        const { cards } = parseCardsFromLLM(crossRaw);
        allAnkiNotes.push(
          ...toAnkiNotes(cards, deckName, this.settings.basicModelName, this.settings.clozeModelName, "cross-link")
        );
      } catch {
        new Notice("Cross-link card generation failed, skipping");
      }
    }

    return allAnkiNotes;
  }
}
