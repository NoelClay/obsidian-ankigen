import { App, PluginSettingTab, Setting } from "obsidian";
import type AnkiGenPlugin from "../main";
import { DEFAULT_SETTINGS } from "./types";

export class AnkiGenSettingTab extends PluginSettingTab {
  plugin: AnkiGenPlugin;

  constructor(app: App, plugin: AnkiGenPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "AnkiGen Settings" });

    // LLM section
    containerEl.createEl("h3", { text: "LLM Server" });

    new Setting(containerEl)
      .setName("API Endpoint")
      .setDesc("OpenAI-compatible endpoint (e.g., CLIProxyAPI)")
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_SETTINGS.llmEndpoint)
          .setValue(this.plugin.settings.llmEndpoint)
          .onChange(async (v) => { this.plugin.settings.llmEndpoint = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("API Key")
      .setDesc("Bearer token (leave empty if not required)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.llmApiKey)
          .onChange(async (v) => { this.plugin.settings.llmApiKey = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Model")
      .setDesc("Model name (empty = server default)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.llmModel)
          .onChange(async (v) => { this.plugin.settings.llmModel = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Temperature")
      .setDesc("0.0-1.0 (lower = more factual, default 0.3)")
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.llmTemperature))
          .onChange(async (v) => { this.plugin.settings.llmTemperature = parseFloat(v) || 0.3; await this.plugin.saveSettings(); })
      );

    // Anki section
    containerEl.createEl("h3", { text: "Anki Connection" });

    new Setting(containerEl)
      .setName("Anki-Connect URL")
      .setDesc("Default: http://127.0.0.1:8765")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.ankiConnectUrl)
          .onChange(async (v) => { this.plugin.settings.ankiConnectUrl = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Basic model name")
      .setDesc("Anki note type for Basic cards (locale-dependent)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.basicModelName)
          .onChange(async (v) => { this.plugin.settings.basicModelName = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Cloze model name")
      .setDesc("Anki note type for Cloze cards")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.clozeModelName)
          .onChange(async (v) => { this.plugin.settings.clozeModelName = v; await this.plugin.saveSettings(); })
      );

    // Deck mapping section
    containerEl.createEl("h3", { text: "Deck Mapping" });

    new Setting(containerEl)
      .setName("Strip prefixes")
      .setDesc("Comma-separated folder prefixes to remove (PARA)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.stripPrefixes.join(", "))
          .onChange(async (v) => { this.plugin.settings.stripPrefixes = v.split(",").map((s) => s.trim()).filter(Boolean); await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Deck prefix")
      .setDesc("Prepend to all deck names (e.g., Study)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.deckPrefix)
          .onChange(async (v) => { this.plugin.settings.deckPrefix = v; await this.plugin.saveSettings(); })
      );

    // Advanced section
    containerEl.createEl("h3", { text: "Advanced" });

    new Setting(containerEl)
      .setName("Max context tokens")
      .setDesc("Token limit for batch mode decision (default 100000)")
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.maxContextTokens))
          .onChange(async (v) => { this.plugin.settings.maxContextTokens = parseInt(v) || 100000; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("LLM timeout (ms)")
      .setDesc("Request timeout in milliseconds (default 90000)")
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.llmTimeout))
          .onChange(async (v) => { this.plugin.settings.llmTimeout = parseInt(v) || 90000; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Cross-link cards")
      .setDesc("Generate cross-chapter connection cards in folder/multi mode")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.generateCrossLinks)
          .onChange(async (v) => { this.plugin.settings.generateCrossLinks = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Debug mode")
      .setDesc("Log prompts and responses to developer console")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.debugMode)
          .onChange(async (v) => { this.plugin.settings.debugMode = v; await this.plugin.saveSettings(); })
      );
  }
}
