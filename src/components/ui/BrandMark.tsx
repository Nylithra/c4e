import React from 'react';

/**
 * Code4Ever marka işareti.
 *
 * NEDEN BİLEŞEN, NEDEN <img> DEĞİL
 * --------------------------------
 * İşaretin rengi `currentColor`. Bir SVG `<img src="...">` ile yüklendiğinde ayrı bir belge
 * olarak açılır ve `currentColor` sayfadan DEĞİL, o belgenin kendi varsayılanından (siyah)
 * çözülür — yani siyah zeminde görünmez olur. İşareti satır içi (inline) çizmek, rengin
 * kapsayıcıdan miras alınmasını sağlayan tek yol. Bu yüzden tek bir siyah-beyaz işaret
 * dosyası hem koyu hem açık temada çalışıyor; ikinci bir varlık üretmek gerekmiyor.
 *
 * Geometri `public/logo-mark.svg` ile BİREBİR aynı ve site simgesinden (logo-512.png)
 * piksel ölçülerek çıkarıldı: çerçeve 23..489 (köşe yarıçapı 61), "C" merkezi 148,256 ve
 * "O" merkezi 361,256, ikisi de 32 kalınlığında. Buradaki bir sayı değişirse SVG dosyası da
 * değişmeli, yoksa uygulama içi işaret ile simge birbirinden ayrışır.
 */

interface BrandMarkProps {
  /** Tailwind boyut/renk sınıfları. Renk verilmezse kapsayıcının metin rengini alır. */
  className?: string;
  /**
   * `true` ise işaret dekoratiftir ve ekran okuyucudan gizlenir. Yanında "Code4Ever"
   * yazısı varken bunu kullan: aksi hâlde ad iki kez okunur.
   */
  decorative?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'h-8 w-8', decorative = false }) => (
  <svg
    viewBox="0 0 512 512"
    fill="none"
    className={className}
    role={decorative ? undefined : 'img'}
    aria-hidden={decorative ? true : undefined}
    aria-label={decorative ? undefined : 'Code4Ever'}
  >
    <rect x="36" y="36" width="440" height="440" rx="48" stroke="currentColor" strokeWidth={26} />
    <path d="M197.18 286.73 A58 58 0 1 1 197.18 225.27" stroke="currentColor" strokeWidth={32} />
    <circle cx="361" cy="256" r="57" stroke="currentColor" strokeWidth={32} />
  </svg>
);

/**
 * İşaret + "Code4Ever" yazısı. Kenar çubuğu, mobil başlık ve giriş ekranı aynı kilidi
 * kullansın diye tek yerde duruyor; üç ayrı kopya üç ayrı şekilde eskiyordu.
 */
export const BrandLockup: React.FC<{
  className?: string;
  markClassName?: string;
  textClassName?: string;
}> = ({
  className = 'flex items-center gap-2.5',
  markClassName = 'h-8 w-8 flex-none',
  textClassName = 'text-xl font-extrabold tracking-tight'
}) => (
  <span className={className}>
    <BrandMark className={markClassName} decorative />
    <span className={textClassName}>Code4Ever</span>
  </span>
);
