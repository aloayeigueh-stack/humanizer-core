# humanizer-core

The prompt and the scoring core of **StealthHumanizer**, packaged so another agent can install it and run
it with **its own model**.

It does three things:

1. builds the rewrite instruction (English, German, French, Italian, plus the Chinese engine);
2. calls any OpenAI-compatible `/chat/completions` endpoint you point it at — your model, your key, your
   machine;
3. scores the result with the same detector the app uses, and prints both numbers.

No database, no UI, no key baked in.

## Install

```bash
git clone https://github.com/aloayeigueh-stack/humanizer-core.git
cd humanizer-core
npm install          # installs tsx and typescript only
npm test             # no network: checks the scorer in all four languages
```

`npm install` brings two dev tools. The code itself has no runtime dependencies.

## Use it with your model

Any endpoint that speaks the OpenAI chat format works: llama.cpp, LM Studio, Ollama (`/v1`), vLLM,
OpenRouter, OpenAI, Anthropic via a proxy, or an agent's own bridge.

```bash
export HUMANIZER_BASE_URL=http://127.0.0.1:1234/v1   # your endpoint
export HUMANIZER_MODEL=my-model                      # your model name
export HUMANIZER_API_KEY=sk-...                      # "" is fine for local servers

npx tsx bin/humanize.ts --file draft.txt --lang en
```

It prints the rewrite, then the two scores:

```
input: human 71% | readability 72.3 (Fairly Easy, Flesch (English)) | 65 words

It was late and I was tired, so I paid. The money was gone.

pass 2: human 84% | readability 100 (Very Easy, Flesch (English)) | 22 words
change: 71% → 84%, readability 72.3 → 100
```

### Flags

| Flag | Meaning |
|---|---|
| `--file path` / `--text "…"` / stdin | the text to rewrite |
| `--lang en\|de\|fr\|it\|zh-CN\|zh-TW` | target language (drives the rule set and the scoring) |
| `--style humanize\|academic\|casual\|professional\|technical\|stealth` | prompt overlay |
| `--passes N` | rewrite attempts; the best-scoring one wins (default 2) |
| `--sample "…"` | a writing sample to match |
| `--freeze "word,word"` | words that must not change |
| `--score-only` | skip the model, only measure |
| `--json` | machine-readable output, every metric included |
| `--base-url`, `--model`, `--api-key` | override the environment |

Examples:

```bash
# measure an existing text, no model call
npx tsx bin/humanize.ts --score-only --file draft.txt --lang de

# German, matches a sample, keeps two terms frozen
npx tsx bin/humanize.ts --file entwurf.txt --lang de --sample style.txt --freeze "DIN 5008,GmbH"

# machine output for another agent
npx tsx bin/humanize.ts --file draft.txt --lang it --json | jq '.output | {human, readability, text}'
```

## What is inside

| File | What it holds |
|---|---|
| `src/prompts.ts` | the rewrite instruction: English rules, the German/French/Italian rule sets, the Chinese engine, style overlays |
| `src/detector.ts` | the human score: 20 measured features (lexical chains, cohesion, punctuation, hedges, boosters, nominalizations, clarity, polish, per-language style) |
| `src/readability.ts` | Flesch for English, Amstad for German, Kandel-Moles for French, Flesch-Vacca for Italian, each with its own bands |
| `src/rescue.ts` | the rule-based repair pass: it fixes what a weaker model leaves behind, and it keeps a repair only when the score rises |
| `src/language.ts` | the language detector: one answer for the prompt, the score and the reading scale |
| `src/text-utils.ts`, `src/style-model.ts`, `src/types.ts` | shared helpers and types |
| `data/q1_vocabulary.json` | the academic vocabulary list the academic style uses |

The engine is the same code as the app. Nothing was rewritten for the package, so a score here matches a
score there.

## The language is detected, not chosen

Leave the language on auto and the text decides. `src/language.ts` counts the function words of each
language (German, French, Italian, English) and returns the winner. The rewrite prompt, the style checks,
the reading scale and the repair rules all read that one answer, so a German text can never be scored as
German while its prompt is built for English.

A language with no rule set of its own (Spanish, Portuguese, Dutch and the rest) falls back to English
rather than guessing between the four. Its score is then an English score, and the prompt asks for the
same language back.

## Small models get the same treatment

A small model does not follow every rule. The prompt asks for short sentences, plain words and no stock
phrases; an 8B model gives you some of that. So the engine does not rely on the model for the mechanical
part.

`src/rescue.ts` runs after every answer. It works on the text, not on the model:

- it deletes the filler openers (Furthermore, Moreover, Ultimately, In conclusion) and the set phrases
  (it is important to note, in order to, due to the fact that);
- it swaps long words for short ones (utilisation → use, facilitated → helped);
- it turns the hidden verb back on (made a decision → decided, carry out an inspection → inspect);
- it cuts a sentence over 22 words at a safe seam, and splits trailing “, creating …” clauses;
- it caps dashes and semicolons, and repairs a doubled word or a verb left bare after “has”;
- it shortens the words themselves, which is what Flesch counts: artificial intelligence → AI, customer
  service → support, strategy → plan, achieve → get, modern era → now;
- when reading ease is still under 75, it cuts sentences at 14 words and keeps that only if the score rises.

Reading ease responds to two things only: words per sentence and syllables per word. A paragraph can say
plain things and still score zero, because its words are long. That is why the word table matters more
than the sentence splitter.

Measured on a machine paragraph that scores 59 human and 0.5 reading ease on its own: after the repair,
**79 and 91.5**. A synonym-damaged paragraph goes from 28.1 to 88.7. A text that already scores 91 and 94
is left alone.

Every step runs behind a guard. A step is undone if a number, a name, a quoted span or a link would
disappear. The rewritten text is kept only when the weaker of the two scores goes up. So a weak model
cannot score lower than the text it just wrote — the rules carry it the rest of the way.

## Rules the model follows

The English prompt carries the rules that Strunk & White, Zinsser, Williams, Pinker, Garner, Fowler,
Gowers, Orwell, King, Hale, Evans, Bryson, the plain-language guidelines and the style guides agree on.
The German prompt carries Reiners, Engel, Schneider, Weinrich, von Polenz, Duden, and the
Bundesverwaltungsamt plain-language handbook. French carries Grevisse, the Académie française, OQLF,
Kandel-Moles and the *rédaction claire* guides. Italian carries the Codice di stile, Serianni, Cortelazzo,
the Crusca, and the Flesch-Vacca tradition. About 200 books in total, and their shared rules are in
`src/prompts.ts` as text you can read and edit.

## Honest limits

- The human score is this project's own heuristic, not a commercial detector. It rewards what the corpus
  studies show separates machine prose from human prose, and it says so on every line.
- A short text carries less signal, so the confidence interval widens and length-dependent features are
  skipped instead of scored as zero.
- 100 is reachable on readability. 100 on the human score needs contrived text; the honest top is around
  90–95 on a real draft.
- German, French and Italian readability use published constants, but the syllable count is an estimate.

## License

MIT.
