# Düzeltme testleri

`npm run test:duzeltmeler`

Bu turda düzeltilen hataların geri gelmesini yakalayan 77 senaryo. Tek dosya, bağımlılık
yok, saniyenin altında koşuyor.

## Neden bu biçimde

Projede jest/vitest yok ve hataların çoğu React bileşenlerinin içinde. Ayrı bir test
altyapısı kurmak yerine testler **gerçek kaynak dosyaları okuyor**:

- **Saf mantık** (`getBadgeDetails`, `notifyPostInteraction`) kaynaktan kesilip esbuild ile
  TypeScript'ten çevriliyor ve ÇALIŞTIRILIYOR. Yani test kodun kopyasını değil kendisini
  sınıyor.
- **Sözleşmeler** (hangi sütuna yazılıyor, hangi değer nereden okunuyor) kaynak ile
  `supabase_schema.sql` karşılaştırılarak denetleniyor.

## Kapsam

| Bölüm | Hata |
|---|---|
| A | Rozet eşleştirmesindeki `includes()` yakalayıcıları özel rozetleri yutuyordu: ev simgeli her rozet "Kapalı Beta", adında spark geçen her rozet "Spark Destekçi" oluyordu. Özel rozet kimliği `Math.random()` idi, bu yüzden tekilleştirme çalışmıyordu. |
| B | Yorum bildiriminde `recipient_id`, `target_id` ve `created_at` YOKTU; bildirim gönderi sahibine değil yorumu yazana gidiyordu. Beğeni ve repost hiç bildirim üretmiyordu. |
| C | `createJobListing` tabloda OLMAYAN üç sütuna yazıyordu (`author_username`, `author_name`, `author_avatar`); her ilan oluşturma dört istek harcıyor ve yeniden deneme sınırına dayanıyordu. `author_id` ise hiç yazılmıyordu. Başvuru satırında `applicant_display_name`, `applicant_avatar`, `job_title` ve `status` kaydedilmiyordu — ilan sahibi başvuranların hepsini aynı stok fotoğrafla görüyordu. |
| D | Başvuru kimliği rastgeleydi, yani aynı kişi aynı ilana birden çok kez başvurabiliyordu. "Başvurdu mu?" kontrolü büyük/küçük harfe duyarlıydı, bu yüzden başvurudan sonra bile "Başvur" düğmesi duruyordu. Başvuru penceresi sonucu beklemeden "gönderildi" diyordu. |
| E | `reportSystemErrorInSupabase` ve `reportPostInSupabase` her zaman `success: true` döndürüyordu; pencereler de sonucu hiç okumuyordu. Bildirim sunucuya hiç ulaşmasa bile kullanıcı "İletildi" görüyordu. |
| F | Tema jetonlarında mavi ton kalıntısı, üç renkli zemin gradyanı, mor marka gradyanı. Beyaza dönen marka yüzeylerinin üstünde beyaz metin kalmadığının kontrolü de burada (kalsaydı düğmeler boş dikdörtgen olurdu). Logonun SVG hâli ile React bileşeni aynı geometriyi taşımalı. |

## Doğrulandı

Testlerin işe yaradığı, düzeltmeler tek tek geri konularak kanıtlandı: altı hatanın
her biri geri konduğunda ilgili senaryolar düşüyor (10 + 1 senaryo), geri alınınca
77/77'ye dönüyor.
