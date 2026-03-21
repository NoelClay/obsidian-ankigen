import { Plugin } from "obsidian";

export default class AnkiGenPlugin extends Plugin {
  async onload() {
    console.log("AnkiGen loaded");
  }
}
