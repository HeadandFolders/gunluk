import { foldTr } from '../src/lib/turkish';
import { isJournalQuestion, isShownQuestion } from '../src/agents/question-shape';

const bank = [
  'Bugün verdiğin bir kararda seni ne yönlendirdi: kendi isteğin mi, yoksa birini memnun etmek mi?',
  'Hangi düşüncen seni yoruyor, ve o düşünce doğru olmasa hayatında ne değişirdi?',
  'Bu hafta neyi erteledin, çünkü sonucu seni korkutuyor?',
  'Kendine karşı en çok hangi konuda sert davranıyorsun?',
  'Beş yıl sonraki sen, bugünkü senin hangi alışkanlığını bırakmanı isterdi?',
  'Sana ait bir isteği, dışarıdan gelen bir beklentiden nasıl ayırırsın?',
  'Bugün hangi anda gerçekten burada olduğunu hissettin?',
  'Korkmasaydın bu ay neyi denemek isterdin?',
];

const bad = [
  'Bugün çok yoruldum.',
  'Bugün kitap okudum ve ne yapacağımı bilmiyorum.',
  'Bugün ne yedin?',
  'Bu sabah ne yaptın?',
  'Ne?',
  'Hayat güzel mi. Sonra ne oldu?',
  'Şu anda nerede oturuyorsun?',
];

let failed = 0;
for (const q of bank) {
  const ok = isShownQuestion(q);
  console.log(ok ? 'KEEP' : 'DROP', q.length, q);
  if (!ok) failed++;
}
for (const q of bad) {
  const ok = isShownQuestion(q);
  console.log(ok ? 'LEAK' : 'BLOCK', q);
  if (ok) failed++;
}
console.log('fold sample', foldTr('mı mü nasıl'));
console.log(isJournalQuestion('Korkmasaydın bu ay neyi denemek isterdin?') ? 'q ok' : 'q bad');
if (failed) process.exit(1);
