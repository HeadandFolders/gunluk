/* End-to-end check of the correction pipeline against a live endpoint.
   Run: npx tsx scripts/check-model.ts [baseUrl] [model] */
import { locateItems, type RawItem } from '../src/correct/align';
import { buildCorrectionMessages, CORRECTION_JSON_SCHEMA } from '../src/correct/prompt';
import { createHttpProvider, parseJsonLoose } from '../src/llm/http';

const baseUrl = process.argv[2] ?? 'http://localhost:1234/v1';
const model = process.argv[3] ?? 'google/gemma-4-e4b';

const SAMPLE = `Dün akşam eve geldim ve kitapı okudum. Üç kitaplar aldım geçen hafta.
Yarın arkadaşım ile sinemaya gitmek istiyorum. Çok yorgunum çünkü çok çalıştim.`;

async function main() {
  console.log(`endpoint : ${baseUrl}`);
  console.log(`model    : ${model}\n`);
  console.log(`--- entry ---\n${SAMPLE}\n`);

  const provider = createHttpProvider({ baseUrl, model });
  const started = Date.now();

  const res = await provider.complete({
    messages: buildCorrectionMessages(SAMPLE, { level: 'B1' }),
    jsonSchema: CORRECTION_JSON_SCHEMA,
    temperature: 0.2,
  });

  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`--- responded in ${elapsed}s, ${res.tokensUsed} tokens ---\n`);

  const parsed = ((): { corrected_text?: unknown; overall_note?: unknown; items?: unknown } => {
    try {
      return parseJsonLoose(res.text);
    } catch {
      console.log('JSON PARSE FAILED. Raw response:\n');
      console.log(res.text.slice(0, 1500));
      throw new Error('model did not return usable JSON');
    }
  })();

  console.log('corrected_text:');
  console.log(typeof parsed.corrected_text === 'string' ? parsed.corrected_text : '(missing)');
  console.log('\noverall_note:');
  console.log(typeof parsed.overall_note === 'string' ? parsed.overall_note : '(missing)');

  const raw: RawItem[] = Array.isArray(parsed.items) ? (parsed.items as RawItem[]) : [];
  const located = locateItems(SAMPLE, raw);

  console.log(`\nitems returned : ${raw.length}`);
  console.log(`items located  : ${located.length}`);
  console.log(`items dropped  : ${raw.length - located.length}`);

  if (raw.length > located.length) {
    console.log('\ndropped (not an exact substring of the entry):');
    for (const item of raw) {
      const orig = typeof item.original === 'string' ? item.original : '';
      if (orig && !SAMPLE.includes(orig)) console.log(`  · ${JSON.stringify(orig)}`);
    }
  }

  console.log('\nlocated corrections:');
  for (const item of located) {
    console.log(`  [${item.category}/${item.severity}] ${item.original} → ${item.replacement}`);
    if (item.explanation) console.log(`      ${item.explanation}`);
  }
}

main().catch((e) => {
  console.error(`FAILED: ${e?.message ?? e}`);
  process.exit(1);
});
