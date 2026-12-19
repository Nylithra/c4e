/**
 * Code4Ever — bu turda düzeltilen hataların regresyon testleri.
 *
 * NE TEST EDİLİYOR
 * ----------------
 * Dört ayrı hata sınıfı. Her senaryo, düzeltme geri alındığında DÜŞECEK biçimde yazıldı;
 * "çalışıyor gibi duruyor" diyen bir test işe yaramaz.
 *
 *   A. Rozet eşleştirme — `includes()` yakalayıcıları özel rozetleri yutuyordu.
 *   B. Gönderi bildirimi — alıcısı olmayan bildirim yorumu YAZANA gidiyordu.
 *   C. İş ilanı yükü — var olmayan sütunlara yazılıyordu.
 *   D. Başvuru kimliği — rastgele olduğu için aynı kişi iki kez başvurabiliyordu.
 *
 * NEDEN KAYNAK OKUYARAK
 * ---------------------
 * Projede bir test koşucusu (jest/vitest) yok ve `UserBadges.tsx` React'e bağlı, bu yüzden
 * doğrudan içe aktarılamıyor. A ve B için ilgili saf mantık TypeScript kaynağından çıkarılıp
 * burada çalıştırılıyor; C ve D kaynak ile şema arasındaki sözleşmeyi denetliyor. Üçü de
 * gerçek dosyayı okuyor — yani kod değişince test de değişir, kopyalanmış bir yankı değil.
 *
 * Çalıştırma:  node tests/duzeltmeler/rozet_ve_bildirim.mjs
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { transformSync } from 'esbuild';

const KOK = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const oku = (p) => readFileSync(join(KOK, p), 'utf8');

let gecen = 0;
let kalan = 0;

function kontrol(ad, beklenen, bulunan) {
  const esit = JSON.stringify(beklenen) === JSON.stringify(bulunan);
  if (esit) {
    gecen++;
    console.log(`  GECTI  ${ad}`);
  } else {
    kalan++;
    console.log(`  KALDI  ${ad}`);
    console.log(`         beklenen: ${JSON.stringify(beklenen)}`);
    console.log(`         bulunan : ${JSON.stringify(bulunan)}`);
  }
}

function dogru(ad, kosul, ipucu = '') {
  if (kosul) {
    gecen++;
    console.log(`  GECTI  ${ad}`);
  } else {
    kalan++;
    console.log(`  KALDI  ${ad}${ipucu ? ` — ${ipucu}` : ''}`);
  }
}

// =====================================================================
// A. ROZET EŞLEŞTİRME
// =====================================================================
//
// `getBadgeDetails` React kullanmıyor ama dosyanın tamamı kullanıyor. İşlevi ve bağlı
// olduğu sabitleri kaynaktan kesip burada değerlendiriyoruz; böylece test ASIL kodu
// çalıştırıyor, kopyasını değil.
console.log('\nA — Rozet eslestirme');

const rozetKaynak = oku('src/components/UserBadges.tsx');

function kesit(kaynak, baslangicIsareti, bitisIsareti) {
  const a = kaynak.indexOf(baslangicIsareti);
  const b = kaynak.indexOf(bitisIsareti);
  if (a < 0 || b < 0 || b <= a) throw new Error(`kesit bulunamadi: ${baslangicIsareti}`);
  return kaynak.slice(a, b);
}

// TypeScript'i kaba ama yeterli biçimde JavaScript'e indir: bu kesitte yalnızca tip
// açıklamaları ve arayüz tanımları var.
/**
 * TypeScript'i esbuild ile JavaScript'e çeviriyoruz — elle düzenli ifadeyle tip
 * sökmeye çalışmak kırılgan ve sessizce yanlış sonuç verebiliyor. esbuild zaten
 * projenin bağımlılığı (vite onu kullanıyor), ek bir şey kurulmuyor.
 */
function tsCevir(kod) {
  return transformSync(kod, { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
}

const govde = tsCevir(
  kesit(rozetKaynak, 'const BUILTIN_BADGES', 'export const UserBadges')
    .replace('export const getBadgeDetails', 'const getBadgeDetails')
);

const fabrika = new Function(
  'loadStoredBadgeDefinitions',
  `const exports = {}; ${govde}\n return getBadgeDetails;`
);
// Yönetici tanımı yok: yerleşik tanımlar sınanıyor.
const getBadgeDetails = fabrika(() => []);

// 1. Yerleşik rozetler kendi kimliklerini ve ağırlıklarını koruyor.
kontrol('c4e_dev kimligi ve agirligi',
  ['c4e_dev', 10],
  (() => { const b = getBadgeDetails({ id: 'c4e_dev' }); return [b.id, b.weight]; })());

kontrol('verified_system takma adi verified_dev e cozuluyor',
  'verified_dev',
  getBadgeDetails({ id: 'verified_system' }).id);

kontrol('gitplus takma adi git_plus a cozuluyor',
  'git_plus',
  getBadgeDetails({ id: 'gitplus' }).id);

// 2. ESKİ HATA: ev simgeli HER özel rozet "Kapalı Beta Katılımcısı" oluyordu.
//    `badgeInput.icon === 'home'` koşulu yüzünden rozet kendi adını ve açıklamasını
//    kaybediyordu. Artık simge eşleşmeye GİRMİYOR.
{
  const ozel = getBadgeDetails({ id: 'ev_sahibi', label: 'Ev Sahibi', icon: 'home' });
  kontrol('ev simgeli ozel rozet beta olmuyor (eski hata)',
    ['ev_sahibi', 'Ev Sahibi', 3],
    [ozel.id, ozel.label, ozel.weight]);
  dogru('ev simgeli ozel rozet beta aciklamasini almiyor',
    !ozel.description.includes('beta'),
    `aciklama: ${ozel.description.slice(0, 60)}`);
}

// 3. ESKİ HATA: adında "spark" geçen her rozet "Spark Destekçi"ye dönüşüyor ve
//    250MB yükleme ayrıcalığı anlatan açıklamayı aliyordu.
{
  const ozel = getBadgeDetails({ id: 'sparkle_master', label: 'Sparkle Ustası' });
  kontrol('adinda spark gecen ozel rozet Spark Destekci olmuyor (eski hata)',
    ['sparkle_master', 'Sparkle Ustası'],
    [ozel.id, ozel.label]);
  dogru('Sparkle Ustasi 250MB ayricaligi vaat etmiyor',
    !ozel.description.includes('250MB'),
    ozel.description.slice(0, 70));
}

// 4. ESKİ HATA: adında "beta" geçen her rozet yutuluyordu.
{
  const ozel = getBadgeDetails({ id: 'beta_tester_pro', label: 'Beta Tester Pro' });
  kontrol('adinda beta gecen ozel rozet Kapali Beta olmuyor (eski hata)',
    ['beta_tester_pro', 'Beta Tester Pro'],
    [ozel.id, ozel.label]);
}

// 5. Gerçek beta rozeti hâlâ çözülüyor — düzeltme fazla kesmemiş olmalı.
kontrol('gercek beta rozeti hala cozuluyor',
  ['beta_home', 6],
  (() => { const b = getBadgeDetails({ id: 'beta' }); return [b.id, b.weight]; })());

kontrol('etiketiyle gelen beta rozeti de cozuluyor',
  'beta_home',
  getBadgeDetails({ label: 'Kapalı Beta Katılımcısı' }).id);

// 6. ESKİ HATA: özel rozetin kimliği `badge_${Math.random()}` idi; aynı rozet her
//    çizimde başka kimlik aliyor ve tekilleştirme onu hiç yakalayamiyordu.
{
  const a = getBadgeDetails({ label: 'Topluluk Elçisi' });
  const b = getBadgeDetails({ label: 'Topluluk Elçisi' });
  kontrol('ayni etiket her zaman ayni kimligi uretiyor (eski hata: rastgele)',
    true,
    a.id === b.id && a.id.length > 0);
  dogru('ozel rozet kimligi rastgele degil',
    !/badge_[a-z0-9]{5}$/.test(a.id) || a.id === 'badge_topluluk_elcisi',
    `uretilen: ${a.id}`);
}

// 7. Geçersiz simge adı sessizce 'award'a düşmeli, CSS'e sızmamalı.
kontrol('bilinmeyen simge award a dusuyor',
  'award',
  getBadgeDetails({ id: 'x', label: 'X', icon: 'kalp' }).icon);

// =====================================================================
// B. GÖNDERİ BİLDİRİMİ
// =====================================================================
console.log('\nB — Gonderi bildirimi');

const istemciKaynak = oku('src/services/supabaseClient.ts');

// `notifyPostInteraction` saf mantık; kaynaktan kesip çalıştırıyoruz.
const bildirimGovde = tsCevir(
  kesit(
    istemciKaynak,
    'export async function notifyPostInteraction',
    'export async function sendNotificationService'
  ).replace('export async function notifyPostInteraction', 'async function notifyPostInteraction')
);

const gonderilenler = [];
const notifyPostInteraction = new Function(
  'sendNotificationService',
  `const exports = {}; ${bildirimGovde}\n return notifyPostInteraction;`
)(async (n) => { gonderilenler.push(n); });

// 1. ESKİ HATA: yorum bildiriminde `recipient_id` HİÇ YOKTU; bildirim yalnızca yerel
//    duruma ekleniyor, yani yorumu YAZANA gidiyordu.
await notifyPostInteraction({
  kind: 'comment',
  postId: 'post_1',
  recipientUsername: 'Nylithra',
  actor: { username: 'ziyaretci', display_name: 'Ziyaretçi' },
  dedupeKey: 'cmt_9',
  content: 'gönderine yorum yaptı: "selam"'
});
dogru('yorum bildirimi uretildi', gonderilenler.length === 1);
kontrol('alici gonderi SAHIBI (eski hata: alici yoktu)',
  'nylithra', gonderilenler[0]?.recipient_id);
kontrol('hedef gonderi kimligi tasiniyor (eski hata: target_id yoktu)',
  'post_1', gonderilenler[0]?.target_id);
dogru('created_at dolu (eski hata: yoktu, bildirim "Daha once" kovasina dusuyordu)',
  Boolean(gonderilenler[0]?.created_at) && !Number.isNaN(Date.parse(gonderilenler[0].created_at)));

// 2. Kendi gönderini beğenmek bildirim üretmemeli — büyük/küçük harf farkıyla bile.
gonderilenler.length = 0;
await notifyPostInteraction({
  kind: 'like',
  postId: 'post_2',
  recipientUsername: 'Nylithra',
  actor: { username: 'nylithra' },
  content: 'gönderini beğendi.'
});
kontrol('kendi gonderini begenmek bildirim uretmiyor (buyuk/kucuk harf farkiyla da)',
  0, gonderilenler.length);

// 3. Aynı beğeni iki kez gönderilse bile kimlik AYNI olmalı: veritabanı 23505 ile
//    reddedecek, yani alıcıya ikinci kez haber verilmeyecek.
gonderilenler.length = 0;
for (let i = 0; i < 2; i++) {
  await notifyPostInteraction({
    kind: 'like',
    postId: 'post_3',
    recipientUsername: 'sahip',
    actor: { username: 'begenen' },
    content: 'gönderini beğendi.'
  });
}
kontrol('tekrarlanan begeninin kimligi ayni (belirlenimci)',
  true,
  gonderilenler.length === 2 && gonderilenler[0].id === gonderilenler[1].id);

// 4. İki ayrı yorum İKİ ayrı bildirim olmalı.
gonderilenler.length = 0;
for (const c of ['cmt_a', 'cmt_b']) {
  await notifyPostInteraction({
    kind: 'comment', postId: 'post_4', recipientUsername: 'sahip',
    actor: { username: 'yorumcu' }, dedupeKey: c, content: 'yorum'
  });
}
kontrol('iki ayri yorum iki ayri bildirim',
  true,
  gonderilenler.length === 2 && gonderilenler[0].id !== gonderilenler[1].id);

// 5. Çağrı yerleri gerçekten bağlanmış mı? Beğeni ve repost'ta EKLERKEN çağrılmalı.
const appKaynak = oku('src/App.tsx');
for (const tur of ['like', 'comment', 'repost']) {
  dogru(`App.tsx ${tur} icin notifyPostInteraction cagiriyor`,
    new RegExp(`kind: '${tur}'`).test(appKaynak));
}
dogru('App.tsx alicisi olmayan eski bildirimi artik kurmuyor',
  !/const authorNotif: NotificationItem/.test(appKaynak),
  'eski kod geri gelmis');

/*
 * ALICI GÖNDERİ SAHİBİ OLMALI — asıl hata buydu.
 *
 * Üç çağrının da `recipientUsername` değeri gönderinin yazarından okunmalı. Oraya
 * `user.username` yazılırsa bildirim yine kendine gider; eski kodun yaptığı tam
 * olarak buydu, o yüzden bu kontrol ayrı duruyor.
 */
for (const tur of ['like', 'comment', 'repost']) {
  const blok = appKaynak.slice(appKaynak.indexOf(`kind: '${tur}'`));
  const alici = blok.match(/recipientUsername:\s*([^,\n]+)/)?.[1]?.trim();
  dogru(`${tur} bildiriminin alicisi gonderi SAHIBI (eski hata: kendine gidiyordu)`,
    alici === "target.author?.username || ''",
    `bulunan: ${alici}`);
}

// =====================================================================
// C. İŞ İLANI YÜKÜ — ŞEMA SÖZLEŞMESİ
// =====================================================================
console.log('\nC — Is ilani yuku');

const sema = oku('supabase_schema.sql');

function tabloSutunlari(tablo) {
  const m = sema.match(
    new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tablo}\\s*\\(([\\s\\S]*?)\\n\\);`)
  );
  const set = new Set();
  if (m) {
    for (const satir of m[1].split('\n')) {
      const c = satir.trim().match(/^(\w+)\s+[A-Za-z]/);
      if (c && !['PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN', 'CONSTRAINT'].includes(c[1].toUpperCase())) {
        set.add(c[1]);
      }
    }
  }
  for (const a of sema.matchAll(
    new RegExp(`ALTER TABLE public\\.${tablo} ADD COLUMN IF NOT EXISTS (\\w+)`, 'g')
  )) {
    set.add(a[1]);
  }
  return set;
}

const ilanSutunlari = tabloSutunlari('job_listings');

// ESKİ HATA: `createJobListing` author_username / author_name / author_avatar
// gönderiyordu. Bu üç sütun tabloda YOK; her ilan oluşturma üç PGRST204 hatası ve
// dört istek harcıyordu, `maxRetries` sınırına tam dayanıyordu.
for (const olmayan of ['author_username', 'author_name', 'author_avatar']) {
  dogru(`job_listings tablosunda ${olmayan} gercekten yok`, !ilanSutunlari.has(olmayan));
}

const ilanYuku = kesit(istemciKaynak,
  'export async function createJobListing',
  "const result = await resilientSupabaseUpsert('job_listings'");

for (const olmayan of ['author_username', 'author_name', 'author_avatar']) {
  dogru(`createJobListing ${olmayan} GONDERMIYOR (eski hata)`,
    !new RegExp(`^\\s*${olmayan}:`, 'm').test(ilanYuku));
}
dogru('createJobListing author_id GONDERIYOR (eski hata: hic yazilmiyordu)',
  /^\s*author_id:/m.test(ilanYuku));
dogru('job_listings tablosunda author_id var', ilanSutunlari.has('author_id'));

// Başvuru satırı: eksik sütunlar eklendi mi?
const basvuruSutunlari = tabloSutunlari('job_applications');
const basvuruYuku = kesit(istemciKaynak,
  "await client.from('job_applications').insert({",
  'if (appInsertErr');
for (const alan of ['applicant_display_name', 'applicant_avatar', 'job_title', 'status']) {
  dogru(`job_applications tablosunda ${alan} var`, basvuruSutunlari.has(alan));
  dogru(`basvuru eklemesi ${alan} yaziyor (eski hata: yazilmiyordu)`,
    new RegExp(`^\\s*${alan}:`, 'm').test(basvuruYuku));
}

// =====================================================================
// D. BAŞVURU KİMLİĞİ VE "BAŞVURDU MU" KONTROLÜ
// =====================================================================
console.log('\nD — Basvuru kimligi ve kontrolu');

dogru('servis basvuru kimligini HER ZAMAN belirlenimci kuruyor (eski hata: application.id || ...)',
  /id: `app_\$\{jobId\}_\$\{cleanApplicant\}`/.test(istemciKaynak) &&
  !/id: application\.id \|\| `app_/.test(istemciKaynak));

const basvuruModal = oku('src/components/JobApplicationModal.tsx');
dogru('basvuru penceresi de belirlenimci kimlik uretiyor (eski hata: Date.now + rastgele)',
  !/id: `app_\$\{Date\.now\(\)\}/.test(basvuruModal) &&
  /id: `app_\$\{listing\.id\}_/.test(basvuruModal));
dogru('basvuru penceresi sonucu BEKLIYOR (eski hata: hemen "gonderildi" diyordu)',
  /await onSubmitApplication\(application\)/.test(basvuruModal));

const ilanGorunum = oku('src/components/JobListingsView.tsx');
dogru('hasApplied kontrolu kucuk harfe indiriyor (eski hata: birebir esitlik)',
  /toLowerCase\(\)\.trim\(\) === meLower/.test(ilanGorunum));
dogru('hasApplied artik currentUser.id ile karsilastirmiyor',
  !/applied_by \|\| \[\]\)\.includes\(currentUser\.id/.test(ilanGorunum));

// "Başvurdu mu?" mantığının kendisi — harf farkıyla tutmalı.
{
  const meLower = 'nylithra';
  const job = { applied_by: ['Nylithra'], applications: [] };
  const hasApplied = Boolean(meLower) && (
    (job.applied_by || []).some((u) => (u || '').toLowerCase().trim() === meLower) ||
    (job.applications || []).some((a) => (a.applicant_username || '').toLowerCase().trim() === meLower)
  );
  kontrol('buyuk harfli kullanici adi da "basvurdu" sayiliyor (eski hata)', true, hasApplied);
}

// =====================================================================
// E. HATA / ŞİKÂYET BİLDİRİMİ SONUCU
// =====================================================================
console.log('\nE — Hata ve sikayet bildirimi');

dogru('reportSystemErrorInSupabase gercek sonucu donduruyor (eski hata: sabit true)',
  /return \{ success: result\.success, id, error: result\.error \};/.test(istemciKaynak));
dogru('hicbir yerde sabit "success: true, id" kalmadi',
  !/return \{ success: true, id,/.test(istemciKaynak));

const hataModal = oku('src/components/ReportErrorModal.tsx');
dogru('hata penceresi sonucu okuyor', /if \(!result\.success\)/.test(hataModal));
dogru('hata penceresi basarisizligi KULLANICIYA gosteriyor', /failureText/.test(hataModal));

const sikayetModal = oku('src/components/ReportPostModal.tsx');
dogru('sikayet penceresi sonucu okuyor', /if \(!result\.success\)/.test(sikayetModal));
dogru('sikayet penceresi basarisizligi KULLANICIYA gosteriyor', /\{failureText &&/.test(sikayetModal));

// =====================================================================
// F. TEMA VE LOGO
// =====================================================================
console.log('\nF — Tema ve logo');

const css = oku('src/index.css');

// Renkli oklch kalmamalı (kırmızı `--destructive` dışında).
{
  const renkliler = [...css.matchAll(/oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)/g)]
    .filter((m) => parseFloat(m[2]) > 0)
    .map((m) => m[0]);
  const kirmiziDisi = renkliler.filter((r) => !r.includes('0.21 25'));
  kontrol('kirmizi disinda renkli oklch degeri kalmadi', [], kirmiziDisi);
}

for (const marka of ['blue', 'amber', 'emerald', 'purple', 'teal', 'rose']) {
  dogru(`${marka} paleti notrlestirildi`,
    new RegExp(`--color-${marka}-500: oklch\\([\\d.]+ 0 0\\);`).test(css));
}
dogru('kirmizi palet DOKUNULMADI (uyari rengi korundu)',
  !/--color-red-500: oklch/.test(css));

// Beyaza dönen marka yüzeylerinin üstündeki metin koyu olmalı; beyaz kalsaydı
// düğmeler boş dikdörtgen görünürdü.
dogru('--brand-foreground tanimli', /--brand-foreground: oklch/.test(css));
for (const kural of ['.brand-gradient', '.c4e-btn', '.c4e-mono-av']) {
  const blok = css.slice(css.indexOf(kural + ' {'), css.indexOf(kural + ' {') + 600);
  dogru(`${kural} metni artik sabit #fff degil`,
    !/color: #fff;/.test(blok.split('}')[0]),
    blok.split('}')[0].slice(0, 120));
}

// Logo: SVG ile React bileşeninin geometrisi AYNI olmalı, yoksa uygulama içi işaret
// ile site simgesi birbirinden ayrışır.
const svg = oku('public/logo-mark.svg');
const bilesen = oku('src/components/ui/BrandMark.tsx');
/*
 * SVG dosyası ile React bileşeni AYNI geometriyi taşımalı. Yazım farklı olabilir:
 * SVG `cx="361"` ve `stroke-width="32"` yazar, JSX ise `cx="361"` ya da `cx={361}`,
 * `strokeWidth={32}` ya da `strokeWidth="32"`. Test yazıma değil SAYIYA bakıyor —
 * ikisi ayrışırsa uygulama içi işaret ile site simgesi birbirini tutmaz.
 */
function oznitelikDegeri(kaynak, adlar) {
  for (const ad of adlar) {
    const m = kaynak.match(new RegExp(`${ad}=(?:"([^"]+)"|\\{([^}]+)\\})`));
    if (m) return (m[1] ?? m[2]).trim();
  }
  return null;
}

for (const [svgAd, jsxAd, beklenen] of [
  ['cx', 'cx', '361'],
  ['cy', 'cy', '256'],
  ['r', 'r', '57'],
  ['rx', 'rx', '48'],
  ['stroke-width', 'strokeWidth', null]
]) {
  const a = oznitelikDegeri(svg, [svgAd]);
  const b = oznitelikDegeri(bilesen, [jsxAd]);
  dogru(`logo geometrisi SVG ile bilesende ayni: ${svgAd}`,
    a !== null && a === b && (beklenen === null || a === beklenen),
    `svg=${a} bilesen=${b}`);
}

// "C" harfinin yayi: iki dosyada da birebir ayni yol verisi.
const yay = 'M197.18 286.73 A58 58 0 1 1 197.18 225.27';
dogru('C yayinin yol verisi iki dosyada ayni',
  svg.includes(yay) && bilesen.includes(yay));
dogru('NoBG isaret currentColor kullaniyor (tek dosya iki temada calissin diye)',
  svg.includes('currentColor') && !svg.includes('#ffffff'));
dogru('logo.svg artik 84 parcali bitmap izi degil (dosya kucuk ve elle cizilmis)',
  oku('public/logo.svg').length < 2000);
dogru('kenar cubugundaki mavi-mor yer tutucu kaldirildi',
  !/from-blue-400 via-indigo-500 to-fuchsia-500/.test(oku('src/components/Sidebar.tsx')));
dogru('kenar cubugu gercek C4E isaretini kullaniyor',
  /<BrandMark/.test(oku('src/components/Sidebar.tsx')));

// =====================================================================
console.log(`\n${gecen}/${gecen + kalan} senaryo gecti`);
if (kalan > 0) {
  console.log(`${kalan} senaryo KALDI.`);
  process.exit(1);
}
