import React, { useState } from 'react';
import { CheckCircle2, Home, Shield, Code, Star, Sparkles, X, Award, GitBranch } from 'lucide-react';
import { UserProfile, BadgeItem, BadgeDefinition } from '../types';
import { loadStoredBadgeDefinitions } from '../services/supabaseClient';

export interface NormalizedBadge {
  id: string;
  label: string;
  description: string;
  weight: number;
  color: string;
  icon: 'code' | 'shield' | 'check' | 'star' | 'home' | 'sparkles' | 'award' | 'git';
}

interface UserBadgesProps {
  user?: Partial<UserProfile>;
  verified?: boolean;
  badges?: BadgeItem[];
  badgeDefinitions?: BadgeDefinition[];
  showTextLabels?: boolean;
  singleHighestWeightOnly?: boolean;
  className?: string;
}

/**
 * YERLEŞİK ROZET TANIMLARI — TEK KAYNAK.
 *
 * Eskiden her rozet `if` zinciri içinde elle yazılıydı ve zincir `label.includes('spark')`,
 * `label.includes('beta')`, `badgeInput.icon === 'home'` gibi YAKALAYICI koşullar
 * içeriyordu. Bunlar rozetleri birbirine karıştırıyordu:
 *   - ev simgeli HER özel rozet "Kapalı Beta Katılımcısı" oluyor, kendi adını ve
 *     açıklamasını kaybediyordu;
 *   - adında "spark" geçen her rozet ("Sparkle Ustası" gibi) "Spark Destekçi"ye,
 *     250MB yükleme ayrıcalığı anlatan açıklamasıyla birlikte dönüşüyordu;
 *   - adında "beta" geçen her rozet aynı şekilde yutuluyordu.
 *
 * Artık eşleştirme TAM: kimlik ya da etiket birebir tutacak. Takma adlar da açıkça
 * sayılıyor, tahmin yok.
 */
interface BuiltinBadge {
  id: string;
  label: string;
  description: string;
  weight: number;
  icon: NormalizedBadge['icon'];
  /** Birebir eşleşmesi kabul edilen ek kimlikler. */
  aliasIds: string[];
  /** Birebir eşleşmesi kabul edilen ek etiketler (küçük harf). */
  aliasLabels: string[];
}

const BUILTIN_BADGES: BuiltinBadge[] = [
  {
    id: 'c4e_dev',
    label: 'Code4Ever Developer',
    description:
      'Code4Ever platformunun geliştirilmesine ve kodlanmasına katkıda bulunan yazılımcı geliştirici rozeti.',
    weight: 10,
    icon: 'code',
    aliasIds: [],
    aliasLabels: ['code4ever developer', 'c4e developer']
  },
  {
    id: 'c4e_admin',
    label: 'Code4Ever Yetkilisi',
    description:
      'Code4Ever yönetim ve topluluk moderasyon ekibine verilen resmi yetkili unvan rozeti.',
    weight: 9,
    icon: 'check',
    aliasIds: [],
    aliasLabels: ['code4ever yetkilisi', 'c4e yetkilisi', 'code4ever yetkili']
  },
  {
    id: 'git_plus',
    label: 'Git+',
    description:
      'Code4Ever Projesine üyelik veya abonelik yolu ile destek veren kullanıcılara verilen destekçi rozetidir.',
    weight: 8,
    icon: 'git',
    aliasIds: ['gitplus'],
    aliasLabels: ['git+', 'git plus']
  },
  {
    id: 'verified_dev',
    label: 'Doğrulanmış Geliştirici',
    description:
      'Kimliği ve geliştirici profili resmi olarak doğrulanmış üyelere verilen onay rozeti.',
    weight: 8,
    icon: 'check',
    aliasIds: ['verified', 'verified_system'],
    aliasLabels: ['doğrulanmış geliştirici', 'doğrulanmış üye']
  },
  {
    id: 'spark',
    label: 'Spark Destekçi',
    description:
      'Code4Ever açık kaynak projesine maddi destekte bulunan özel Spark destekçi rozetidir. 250MB tek seferde dosya yükleme ayrıcalığı tanır.',
    weight: 7,
    icon: 'sparkles',
    aliasIds: ['c4e_spark'],
    aliasLabels: ['spark', 'spark destekçi', 'destekçi']
  },
  {
    id: 'beta_home',
    label: 'Kapalı Beta Katılımcısı',
    description:
      'Code4Ever platformunun erken aşama kapalı beta test sürecine katılıp platforma destek veren üyelere verilen yeşil ev rozetidir.',
    weight: 6,
    icon: 'home',
    aliasIds: ['beta', 'beta_user', 'closed_beta'],
    aliasLabels: ['kapalı beta katılımcısı', 'yeşil ev', 'beta katılımcısı', 'beta']
  },
  {
    id: 'normal_user',
    label: 'Normal Kullanıcı',
    description: 'Code4Ever topluluğunun kayıtlı aktif üye rozeti.',
    weight: 1,
    icon: 'star',
    aliasIds: [],
    aliasLabels: ['normal kullanıcı']
  }
];

const ICON_NAMES: NormalizedBadge['icon'][] = [
  'code', 'shield', 'check', 'star', 'home', 'sparkles', 'award', 'git'
];

function normalizeIcon(value: unknown): NormalizedBadge['icon'] | null {
  return typeof value === 'string' && (ICON_NAMES as string[]).includes(value)
    ? (value as NormalizedBadge['icon'])
    : null;
}

export const getBadgeDetails = (
  badgeInput: { id?: string; label?: string; icon?: string; color?: string; description?: string },
  customDefinitions?: BadgeDefinition[]
): NormalizedBadge => {
  const label = (badgeInput.label || '').toLowerCase().trim();
  const id = (badgeInput.id || '').toLowerCase().trim();
  const defs = customDefinitions && customDefinitions.length > 0 ? customDefinitions : loadStoredBadgeDefinitions();

  /*
   * 1. Yönetici tarafından tanımlanmış rozetler. Eşleşme TAM; eskiden burada
   *    `id === 'c4e_spark' && d.id === 'spark'` gibi tek tek yazılmış takma ad
   *    kontrolleri vardı ve listenin dışındaki takma adlar hiç tutmuyordu. Takma
   *    adlar artık BUILTIN_BADGES üzerinden çözülüyor, iki yerde ayrı ayrı değil.
   */
  const builtinForInput = BUILTIN_BADGES.find(
    (b) =>
      (id && (b.id === id || b.aliasIds.includes(id))) ||
      (label && (b.label.toLowerCase() === label || b.aliasLabels.includes(label)))
  );

  const matchedDef = defs.find((d) => {
    const defId = d.id.toLowerCase();
    if (id && defId === id) return true;
    if (label && d.label.toLowerCase() === label) return true;
    if (builtinForInput && (defId === builtinForInput.id || builtinForInput.aliasIds.includes(defId))) return true;
    return false;
  });

  if (matchedDef) {
    return {
      id: matchedDef.id,
      label: badgeInput.label && !matchedDef.isDefault ? badgeInput.label : matchedDef.label,
      description: matchedDef.description || badgeInput.description || `${matchedDef.label} rozetidir.`,
      weight: matchedDef.weight || 6,
      color: badgeInput.color && badgeInput.color !== '#3b82f6' ? badgeInput.color : matchedDef.color,
      icon: normalizeIcon(matchedDef.icon) || 'award'
    };
  }

  // 2. Yerleşik rozet.
  if (builtinForInput) {
    return {
      id: builtinForInput.id,
      label: badgeInput.label || builtinForInput.label,
      description: badgeInput.description || builtinForInput.description,
      weight: builtinForInput.weight,
      color: badgeInput.color || '',
      icon: builtinForInput.icon
    };
  }

  /*
   * 3. Özel rozet.
   *
   * ARTIK KİMLİK RASTGELE DEĞİL. Eskiden burada
   * `badge_${Math.random().toString(36)...}` üretiliyordu; aynı rozet her çizimde
   * BAŞKA bir kimlik alıyordu, bu yüzden aşağıdaki tekilleştirme (`seenIds`) onu hiç
   * yakalayamıyor ve aynı rozet listede birden çok kez görünebiliyordu. Kimlik artık
   * etiketten türetiliyor: aynı etiket her zaman aynı kimlik.
   */
  const slug = label.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const defaultDesc = badgeInput.label
    ? `Code4Ever ${badgeInput.label} ayrıcalıklı üye ve abonelik rozetidir.`
    : 'Kullanıcıya özel olarak tanımlanmış özel topluluk rozeti.';

  return {
    id: badgeInput.id || (slug ? `badge_${slug}` : 'badge_custom'),
    label: badgeInput.label || 'Özel Rozet',
    description: badgeInput.description || defaultDesc,
    weight: 3,
    color: badgeInput.color || '',
    icon: normalizeIcon(badgeInput.icon) || 'award'
  };
};

/**
 * Ağırlığa göre görsel vurgu.
 *
 * NEDEN RENK DEĞİL: rozetler yedi ayrı sabit renkle (kırmızı, mor, camgöbeği, turuncu,
 * kehribar, zümrüt, gri) çiziliyordu. İki sorun vardı. Birincisi, siyah-beyaz bir temada
 * yedi renkli hap sayfadaki tek renk kümesiydi. İkincisi ve daha önemlisi: renk SIRA
 * BİLDİRMİYOR. Kırmızının mordan üstün olduğunu kimse bakarak anlayamaz, oysa rozetlerin
 * gerçek bir ağırlık sıralaması var (10 → 1).
 *
 * Vurgu artık o sıralamayı TAŞIYOR: en üst seviye dolu, ortası çerçeveli-parlak, altı
 * soluk. Tek bakışta hangisinin daha üstün olduğu okunuyor.
 */
function emphasisOf(weight: number): { pill: string; icon: string } {
  if (weight >= 9) {
    // En üst: dolu açık yüzey, koyu metin. Ekrandaki en güçlü kontrast.
    return {
      pill: 'bg-foreground text-background border-transparent',
      icon: 'text-background'
    };
  }
  if (weight >= 6) {
    // Orta: çerçeveli, parlak metin.
    return {
      pill: 'bg-white/[0.08] text-foreground border-white/25',
      icon: 'text-foreground'
    };
  }
  // Alt: soluk.
  return {
    pill: 'bg-white/[0.04] text-zinc-300 border-white/[0.12]',
    icon: 'text-zinc-300'
  };
}

export const UserBadges: React.FC<UserBadgesProps> = ({
  user,
  verified: verifiedProp,
  badges: badgesProp,
  badgeDefinitions,
  showTextLabels = false,
  singleHighestWeightOnly = false,
  className = 'inline-flex items-center gap-1.5 flex-wrap'
}) => {
  const [selectedBadgeForDetail, setSelectedBadgeForDetail] = useState<NormalizedBadge | null>(null);

  const isVerified = user ? user.verified : verifiedProp;
  const userBadges = user
    ? (Array.isArray(user.badges) && user.badges.length > 0
        ? user.badges
        : Array.isArray(user.custom_fields?.badges) && user.custom_fields.badges.length > 0
        ? user.custom_fields.badges
        : [])
    : (badgesProp || []);
  const userSub = user?.subscription;

  const normalizedList: NormalizedBadge[] = [];

  /*
   * Aşağıdaki üç blok "zaten var mı?" diye bakarken artık KİMLİĞE bakıyor.
   * Eskiden `label.includes('beta')` / `'doğrulanmış'` gibi metin aramalarıydı ve
   * `getBadgeDetails` kimlikleri zaten tekilleştirdiği için bu aramalar hem gereksiz
   * hem de yanlış eşleşmeye açıktı.
   */
  const normalizedUserBadges = userBadges.map((b) => getBadgeDetails(b, badgeDefinitions));
  const hasId = (id: string) => normalizedUserBadges.some((b) => b.id === id);

  if (isVerified && !hasId('verified_dev')) {
    normalizedList.push(getBadgeDetails({ id: 'verified_dev' }, badgeDefinitions));
  }

  if (user?.betaStatus === 'approved' && !hasId('beta_home')) {
    normalizedList.push(getBadgeDetails({ id: 'beta_home' }, badgeDefinitions));
  }

  normalizedList.push(...normalizedUserBadges);

  if (user && (user.role || '').toLowerCase().includes('spark') && !normalizedList.some((b) => b.id === 'spark')) {
    normalizedList.push(getBadgeDetails({ id: 'spark' }, badgeDefinitions));
  }

  /*
   * Etkin abonelik rozeti.
   *
   * Plan adı yerleşik bir rozete denk geliyorsa O rozet eklenir — eskiden burada
   * etiket, renk, simge ve açıklama ELLE yeniden kuruluyordu, yani aynı rozetin
   * ikinci bir kopyası doğuyor ve `getBadgeDetails`'teki tanımla ayrışabiliyordu.
   * Artık yalnızca kimlik seçiliyor, gerisini tek kaynak (BUILTIN_BADGES) veriyor.
   */
  if (userSub && userSub.isActive && userSub.planName) {
    const plan = userSub.planName.trim().toLowerCase();
    let mappedId: string | null = null;
    if (plan.includes('spark') || plan.includes('destek')) mappedId = 'spark';
    else if (plan.includes('pro')) mappedId = 'c4e_dev';
    else if (plan.includes('git')) mappedId = 'git_plus';
    else if (plan.includes('enterprise')) mappedId = 'c4e_admin';

    if (mappedId) {
      if (!normalizedList.some((b) => b.id === mappedId)) {
        normalizedList.push(getBadgeDetails({ id: mappedId }, badgeDefinitions));
      }
    } else if (!normalizedList.some((b) => b.label.toLowerCase() === plan)) {
      normalizedList.push(
        getBadgeDetails(
          {
            id: `sub_${userSub.planId || 'active'}`,
            label: userSub.planName.trim(),
            description: `Code4Ever ${userSub.planName} desteği kapsamında kullanıcıya tanımlanan özel destekçi rozeti.`,
            icon: 'sparkles'
          },
          badgeDefinitions
        )
      );
    }
  }

  // Kimliğe göre tekilleştir.
  const seenIds = new Set<string>();
  const uniqueList: NormalizedBadge[] = [];
  for (const item of normalizedList) {
    const key = item.id.toLowerCase();
    if (!seenIds.has(key)) {
      seenIds.add(key);
      uniqueList.push(item);
    }
  }

  // En ağırdan hafife.
  uniqueList.sort((a, b) => b.weight - a.weight);

  // Dar yerlerde en fazla üç rozet: Beta, Doğrulanmış ve bir üst rozet birlikte sığsın.
  const displayBadges = singleHighestWeightOnly ? uniqueList.slice(0, 3) : uniqueList;

  if (displayBadges.length === 0) return null;

  const renderIcon = (badge: NormalizedBadge, sizeClass = 'w-3.5 h-3.5', toneClass = '') => {
    const cls = `${sizeClass} flex-shrink-0 ${toneClass}`;
    if (badge.icon === 'home') return <Home className={cls} />;
    if (badge.icon === 'code') return <Code className={cls} />;
    if (badge.icon === 'shield') return <CheckCircle2 className={cls} />;
    if (badge.icon === 'check') return <CheckCircle2 className={cls} />;
    if (badge.icon === 'star') return <Star className={cls} />;
    if (badge.icon === 'sparkles') return <Sparkles className={cls} />;
    if (badge.icon === 'git') return <GitBranch className={cls} />;
    return <Award className={cls} />;
  };

  return (
    <>
      <div className={className}>
        {displayBadges.map((badge, idx) => {
          const tone = emphasisOf(badge.weight);
          return (
            <button
              type="button"
              key={`${badge.id}_${idx}`}
              title={badge.label}
              // Metin etiketi kapalıyken rozet yalnızca bir simge; erişilebilir bir adı
              // olmazsa ekran okuyucuda "düğme" diye geçer.
              aria-label={badge.label}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setSelectedBadgeForDetail(badge);
              }}
              /*
               * Rozet tıklanabilir: detay penceresini açıyor. Fare ile 24px'lik hap boyutu
               * doğru duruyor ama parmakla vurulamayacak kadar küçük, bu yüzden dokunmatik
               * cihazlarda taban 36px'e çıkıyor. Tasarım masaüstünde aynı kalıyor.
               */
              className={`inline-flex items-center justify-center gap-1 px-2 min-h-6 pointer-coarse:min-h-9 pointer-coarse:px-3 rounded-full border text-[12px] font-semibold tracking-wide transition-all cursor-pointer hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tone.pill}`}
            >
              {renderIcon(badge, 'w-3.5 h-3.5', tone.icon)}
              {showTextLabels && <span>{badge.label}</span>}
            </button>
          );
        })}
      </div>

      {/* Rozet detay penceresi */}
      {selectedBadgeForDetail && (
        <div
          className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedBadgeForDetail(null);
          }}
        >
          <div
            className="c4e-sheet relative w-full max-w-sm overflow-hidden text-center p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/*
              Tepe parıltısı rozetin rengiyle çiziliyordu; renk kalkınca nötr bir
              aydınlanmaya dönüştü. Pencerenin kendisi `c4e-sheet`, yani zaten temanın
              yüzeyi — sabit renk kalmadı.
            */}
            <div className="pointer-events-none absolute -top-12 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-white/10 opacity-60 blur-2xl" />

            <button
              type="button"
              onClick={() => setSelectedBadgeForDetail(null)}
              aria-label="Kapat"
              className="absolute top-4 right-4 p-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] text-zinc-400 hover:text-foreground transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="pt-2 flex justify-center relative">
              <div
                className={`flex h-20 w-20 items-center justify-center rounded-2xl border-2 shadow-2xl ring-4 ring-white/10 transition-transform hover:scale-105 ${
                  emphasisOf(selectedBadgeForDetail.weight).pill
                }`}
              >
                {renderIcon(
                  selectedBadgeForDetail,
                  'w-10 h-10',
                  emphasisOf(selectedBadgeForDetail.weight).icon
                )}
              </div>
            </div>

            <div className="relative">
              <h3 className="text-lg font-extrabold text-foreground tracking-tight">
                {selectedBadgeForDetail.label}
              </h3>
            </div>

            <div className="rounded-2xl border border-white/[0.09] bg-white/[0.04] p-4 text-center font-sans text-xs leading-relaxed text-zinc-300 shadow-inner">
              <p className="font-medium">{selectedBadgeForDetail.description}</p>
            </div>

            <button
              type="button"
              onClick={() => setSelectedBadgeForDetail(null)}
              className="c4e-ghost w-full py-2.5 font-bold text-xs text-foreground"
            >
              Tamam
            </button>
          </div>
        </div>
      )}
    </>
  );
};
