#!/usr/bin/env node
// Humanizer core CLI.
// Bring your own model: any OpenAI-compatible /chat/completions endpoint works.
//
//   HUMANIZER_BASE_URL=http://127.0.0.1:1234/v1 \
//   HUMANIZER_MODEL=buffy \
//   npx tsx bin/humanize.ts --file draft.txt --lang en
//
// Add --score-only to skip the model and only measure the text.

import { readFileSync } from "node:fs";
import { detectAI } from "../src/detector.ts";
import { getReadabilityLabel, getBandName } from "../src/readability.ts";
import { getSystemPrompt } from "../src/prompts.ts";
import { rescueForBest } from "../src/rescue.ts";
import type { StylePreset } from "../src/types.ts";

type Args = {
  file?: string;
  text?: string;
  lang: "en" | "de" | "fr" | "it" | "zh-CN" | "zh-TW";
  style: StylePreset;
  baseUrl: string;
  model: string;
  apiKey: string;
  passes: number;
  json: boolean;
  scoreOnly: boolean;
  freeze?: string;
  sample?: string;
};

function parseArgs(argv: string[]): Args {
  const args: Args = {
    lang: "en",
    style: "humanize",
    baseUrl: process.env.HUMANIZER_BASE_URL ?? "http://127.0.0.1:1234/v1",
    model: process.env.HUMANIZER_MODEL ?? "local",
    apiKey: process.env.HUMANIZER_API_KEY ?? "local",
    passes: 2,
    json: false,
    scoreOnly: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--file") args.file = next();
    else if (a === "--text") args.text = next();
    else if (a === "--lang") args.lang = next() as Args["lang"];
    else if (a === "--style") args.style = next() as StylePreset;
    else if (a === "--base-url") args.baseUrl = next();
    else if (a === "--model") args.model = next();
    else if (a === "--api-key") args.apiKey = next();
    else if (a === "--passes") args.passes = Math.max(1, Number(next()) || 1);
    else if (a === "--freeze") args.freeze = next();
    else if (a === "--sample") args.sample = next();
    else if (a === "--json") args.json = true;
    else if (a === "--score-only") args.scoreOnly = true;
  }
  return args;
}

function weaker(d: ReturnType<typeof detectAI>): number {
  return Math.min(Math.round(d.score), Math.round(d.readability.fleschReadingEase));
}

function report(text: string, label: string) {
  const d = detectAI(text);
  const lang = d.readability.language ?? "en";
  const band = getReadabilityLabel(d.readability.fleschReadingEase, lang);
  return {
    label,
    words: d.readability.totalWords,
    human: Math.round(d.score),
    readability: d.readability.fleschReadingEase,
    band: band.label,
    scale: getBandName(lang),
    language: lang,
    weakest: weaker(d),
    confidence: d.confidenceInterval,
    metrics: d.analysis,
    text,
  };
}

async function ask(a: Args, system: string, user: string): Promise<string> {
  const res = await fetch(`${a.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${a.apiKey}`,
    },
    body: JSON.stringify({
      model: a.model,
      temperature: 0.7,
      top_p: 0.95,
      max_tokens: Math.min(8192, Math.max(1024, user.split(/\s+/).length * 4)),
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`model call failed: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("model returned no text");
  }
  return content.trim();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const source = args.text ?? (args.file ? readFileSync(args.file, "utf8") : readFileSync(0, "utf8"));
  const input = source.trim();
  if (!input) {
    console.error("No text. Pass --file, --text, or pipe text in.");
    process.exit(1);
  }

  const before = report(input, "input");

  if (args.scoreOnly) {
    print(before, args.json);
    return;
  }

  const system = getSystemPrompt(args.style, args.sample, args.lang, args.freeze);
  let best: ReturnType<typeof report> | null = null;
  let current = input;

  for (let pass = 1; pass <= args.passes; pass++) {
    const push = best
      ? `\n\nYour last rewrite scored human ${best.human} and readability ${best.readability}. Raise both. ` +
        `Weak points: ${Object.entries(best.metrics)
          .filter(([, v]) => typeof v === "number" && (v as number) < 70)
          .map(([k, v]) => `${k} ${v}`)
          .join(", ") || "none"}. Keep every fact.`
      : "";
    const out = await ask(args, system, `${current}${push}`);
    // Rescue: a small model leaves machine tells behind, so the rules fix what
    // the model missed before anything is scored.
    const repaired = rescueForBest(out, { language: args.lang });
    const scored = report(repaired.text, `pass ${pass}`);
    if (!best || scored.weakest > best.weakest) best = scored;
    current = repaired.text;
    if (best.weakest >= 95) break;
  }

  print(before, args.json, best ?? undefined);
}

function print(
  before: ReturnType<typeof report>,
  json: boolean,
  best?: ReturnType<typeof report>,
) {
  if (json) {
    console.log(JSON.stringify({ input: before, output: best ?? null }, null, 2));
    return;
  }
  const line = (r: ReturnType<typeof report>) =>
    `${r.label}: human ${r.human}% | readability ${r.readability} (${r.band}, ${r.scale}) | ${r.words} words`;
  console.log(line(before));
  if (best) {
    console.log("");
    console.log(best.text);
    console.log("");
    console.log(line(best));
    console.log(
      `change: ${before.human}% → ${best.human}%, readability ${before.readability} → ${best.readability}`,
    );
  }
}

main().catch((err) => {
  console.error(String(err?.message ?? err));
  process.exit(1);
});
