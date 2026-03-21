# AnkiGen — Obsidian Plugin

> Socratic flashcard generator that turns your study notes into graduate-level Anki cards using LLM

AnkiGen reads your Obsidian markdown notes, analyzes them with a 2-stage LLM pipeline, and generates high-quality Anki flashcards with **Socratic questioning**, **hints**, **explanations**, and **cross-concept connections** — all pushed directly to Anki.

## Why AnkiGen?

Most flashcard generators just punch holes in your sentences. AnkiGen is different:

- **Socratic questions** — "Why can't clock speed increase indefinitely?" not "What is clock speed?"
- **Scaffolded hints** — Like a professor's nudge: "Think about the relationship between power and frequency..."
- **Explanations** — Every card includes the *why*, not just the *what*
- **Cross-chapter synthesis** — Connects concepts across multiple notes
- **CS terminology preserved** — `process`, `thread`, `cache` stay in English
- **Custom Anki note types** — Auto-creates `AnkiGen-Socratic` and `AnkiGen-Cloze` with rich card templates

## Features

- **One-click generation** — Ribbon button, command palette, or right-click in file explorer
- **3 modes** — Single note, entire folder, or multi-select
- **2-stage LLM pipeline** — Stage 1 analyzes concept structure, Stage 2 generates cards
- **Smart batching** — Auto-decides batch vs. individual based on token count
- **Status bar health check** — Real-time connection status for Anki + LLM server
- **Cancellation support** — Cancel long-running folder operations mid-way
- **FSRS compatible** — Cards work with Anki's modern FSRS scheduler

## Card Design

### AnkiGen-Socratic (Basic cards)

| Field | Purpose |
|-------|---------|
| **Question** | Socratic/elaborative interrogation question |
| **Hint** | On-demand scaffolding clue (click to reveal) |
| **Answer** | Clear, confident answer |
| **Explanation** | The "why" — reasoning chain |
| **Context** | Where this fits in the bigger CS picture |
| **Difficulty** | basic / intermediate / advanced |

### AnkiGen-Cloze (Cloze deletion cards)

Knowledge reframed from a different angle — never a copy of your original sentence with blanks.

## Educational Philosophy

Built on research-backed learning science:

- **Elaborative Interrogation** (Dunlosky et al.) — "Why?" questions create stronger memory traces
- **Socratic Method** — Guided discovery through questioning
- **Feynman Technique** — If you can't explain it, you don't understand it
- **Desirable Difficulty** (Bjork) — Productive struggle strengthens retrieval
- **Scaffolded Hints** — Calibrate difficulty to stay in the zone of proximal development

## Requirements

| Dependency | Purpose | Install |
|------------|---------|---------|
| [Anki Desktop](https://apps.ankiweb.net/) | Spaced repetition | snap / apt / flatpak |
| [Anki-Connect](https://ankiweb.net/shared/info/2055492159) | Anki REST API | Anki add-on `2055492159` |
| [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) | LLM proxy (OpenAI-compatible) | See installer |

## Installation

### Quick Install (Linux)

```bash
git clone https://github.com/NoelClay/obsidian-ankigen.git
cd obsidian-ankigen
./install.sh
```

The installer auto-detects your Anki installation (snap/flatpak/apt), installs Anki-Connect, sets up CLIProxyAPI, and copies the plugin to your Obsidian vault.

### Manual Install

1. Build the plugin:
   ```bash
   cd plugin
   npm install
   npm run build
   ```
2. Copy `plugin/main.js`, `plugin/manifest.json`, `plugin/styles.css` to:
   ```
   <your-vault>/.obsidian/plugins/obsidian-ankigen/
   ```
3. Enable "AnkiGen" in Obsidian Settings → Community Plugins

## Configuration

In Obsidian Settings → AnkiGen:

| Setting | Default | Description |
|---------|---------|-------------|
| API Endpoint | `http://localhost:8317/v1/chat/completions` | CLIProxyAPI address |
| API Key | `local-key` | Bearer token for the LLM proxy |
| Model | `claude-opus-4-6` | LLM model to use |
| Temperature | `0.7` | Higher = more creative cards |
| Anki-Connect URL | `http://127.0.0.1:8765` | Anki-Connect address |
| Strip prefixes | `00-Inbox, 10-Projects, ...` | PARA folder prefixes to remove from deck names |
| Cross-link cards | `true` | Generate cross-chapter connection cards |

## How It Works

```
Obsidian Note (markdown)
    │
    ▼
┌─────────────────┐
│ Stage 1: Analyze │ ──→ Concept Map (JSON)
│ (LLM call #1)   │     concepts, relationships,
└────────┬────────┘     Feynman questions, depth
         │
         ▼
┌─────────────────┐
│ Stage 2: Generate│ ──→ Flashcard Array (JSON)
│ (LLM call #2)   │     Socratic questions, hints,
└────────┬────────┘     explanations, difficulty
         │
         ▼
┌─────────────────┐
│ Anki-Connect    │ ──→ Cards in Anki
│ (batch push)    │     with custom note types
└─────────────────┘
```

## Development

```bash
cd plugin
npm install
npm run dev      # watch mode
npm test         # run tests (60 tests)
npm run build    # production build
```

## License

[Apache-2.0](LICENSE) — Copyright 2026 NoelClay (Kim Namyoung)
