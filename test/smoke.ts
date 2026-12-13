// Smoke test: no model, no network. It checks that the scorer separates plain
// writing from heavy writing in each supported language, and that the bands load.
import { detectAI } from "../src/detector.ts";
import { getReadabilityLabel, getBandName } from "../src/readability.ts";
import { getSystemPrompt } from "../src/prompts.ts";
import { rescueForBest } from "../src/rescue.ts";
import { detectLanguage } from "../src/language.ts";

let failures = 0;

function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} — ${detail}`);
  if (!ok) failures++;
}

function summary(text: string) {
  const d = detectAI(text);
  return {
    human: Math.round(d.score),
    readability: d.readability.fleschReadingEase,
    language: d.readability.language ?? "en",
  };
}

// English
const enHeavy =
  "Due to the fact that it was late, and in view of the fact that I was tired, I made a decision to pay it. It is important to note that in this section the fact that the money was gone will be discussed.";
const enPlain = "It was late and I was tired, so I paid. The money was gone.";
const en = [summary(enHeavy), summary(enPlain)];
check("english plain beats heavy", en[1].human > en[0].human, `${en[0].human}% → ${en[1].human}%`);

// German
const deHeavy =
  "Im Rahmen der Prüfung erfolgt seitens der Behörde eine Berücksichtigung der Unterlagen, die zur Verfügung gestellt werden. Es wird durch die Mitarbeiter eine Entscheidung getroffen.";
const dePlain = "Die Behörde prüft die Unterlagen. Die Mitarbeiter entscheiden diese Woche.";
const de = [summary(deHeavy), summary(dePlain)];
check("german detected", de[0].language === "de", de[0].language);
check("german plain beats heavy", de[1].human > de[0].human, `${de[0].human}% → ${de[1].human}%`);
check(
  "german band",
  getReadabilityLabel(de[1].readability, "de").label !== undefined,
  `${de[1].readability} = ${getReadabilityLabel(de[1].readability, "de").label}`,
);

// French
const frHeavy =
  "Dans le cadre de la procédure, il convient de procéder à l'examen des documents, et une vérification est effectuée par le service afin de procéder à la mise en œuvre des mesures.";
const frPlain = "Le service examine les documents. Ensuite, il applique les mesures.";
const fr = [summary(frHeavy), summary(frPlain)];
check("french detected", fr[0].language === "fr", fr[0].language);
check("french plain beats heavy", fr[1].human > fr[0].human, `${fr[0].human}% → ${fr[1].human}%`);

// Italian
const itHeavy =
  "Al fine di procedere alla verifica dei documenti, si effettua una valutazione in merito alla richiesta, e viene effettuato l'accertamento dei requisiti da parte dell'ufficio.";
const itPlain = "L'ufficio controlla i documenti. Poi valuta la richiesta.";
const it = [summary(itHeavy), summary(itPlain)];
check("italian detected", it[0].language === "it", it[0].language);
check("italian plain beats heavy", it[1].human > it[0].human, `${it[0].human}% → ${it[1].human}%`);
check("italian band", getBandName("it").includes("Vacca"), getBandName("it"));

// The rescue pass: the rule that lets a weak model reach the same result.
const aiParagraph =
  "Artificial intelligence has revolutionized the way businesses operate in the modern era. The implementation of AI technologies has facilitated unprecedented advancements in automation. Organizations that utilize artificial intelligence are able to optimize their operations. Furthermore, it is important to note that the adoption of these tools requires a comprehensive strategy.";
const rescued = rescueForBest(aiParagraph);
check(
  "rescue lifts a machine paragraph",
  rescued.after.score > rescued.before.score && rescued.text !== aiParagraph,
  `${Math.round(rescued.before.score)}% → ${Math.round(rescued.after.score)}%, read ${rescued.before.readability.fleschReadingEase} → ${rescued.after.readability.fleschReadingEase}`,
);
check(
  "rescue keeps the numbers and names",
  /\b11,300\b/.test(
    rescueForBest("On Sunday morning this site showed 11,300 euros of profit, and furthermore the implementation of the policy was carried out by the team.").text,
  ),
  "11,300 survived",
);
const goodText =
  "On Sunday morning this site showed 11,300 euros of profit. I asked for 4,000 to come out. It was late and I was tired, so I paid it. Ten quiet days followed, and the balance came back where it belonged.";
check("rescue leaves good text alone", rescueForBest(goodText).text === goodText, "unchanged");
check(
  "rescue skips other languages",
  !/\bweil\b/.test(rescueForBest("Im Rahmen der Prüfung erfolgt eine Berücksichtigung der Unterlagen, weil eine Entscheidung getroffen wird.", { language: "de" }).report.applied.join(",")),
  "de table not applied",
);

// Auto-detection: the language drives the prompt, the score and the band.
check("detects german", detectLanguage("Die Behörde prüft die Unterlagen, und die Fristen gelten weiter.") === "de", "de");
check("detects french", detectLanguage("Le service examine les documents, et les délais sont respectés.") === "fr", "fr");
check("detects italian", detectLanguage("L ufficio controlla i documenti, e i termini sono rispettati.") === "it", "it");
check("detects english", detectLanguage("The office checks the documents, and the rules still apply.") === "en", "en");
check(
  "leaves other languages on the default",
  detectLanguage("El servicio revisa los documentos y las medidas se aplican.") === "en",
  "spanish falls back safely",
);

// Prompt carries the language rules
check("german prompt", getSystemPrompt("humanize", undefined, "de").includes("NOMINALSTIL"), "GERMAN_RULES present");
check("french prompt", getSystemPrompt("humanize", undefined, "fr").includes("STYLE VERBAL"), "FRENCH_RULES present");
check("italian prompt", getSystemPrompt("humanize", undefined, "it").includes("SCRIVERE IN ITALIANO"), "ITALIAN_RULES present");

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
