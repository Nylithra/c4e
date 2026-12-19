export interface DynamicCategory {
  id: string;
  name: string;
  icon?: string;
  created_by?: string;
  post_count?: number;
}

const STORAGE_KEY = 'code4ever_dynamic_categories';

/*
 * VARSAYILAN KATEGORİLER — EMOJİSİZ.
 *
 * Altısı da renkli emojiyle geliyordu (💬 💻 🎨 ❓ 🤖 🚀). Siyah-beyaz bir arayüzde
 * kategori şeridi sayfadaki tek renk kümesine dönüşüyordu; üstelik emoji dizilmiş
 * sekmeler "hazır şablon" izlenimi veren en belirgin şeydi.
 *
 * Etiketler zaten kendi başına okunuyor, simge bilgi taşımıyordu. Emoji DESTEĞİ
 * kaldırılmadı: kullanıcı kendi kategorisini oluştururken hâlâ bir simge seçebiliyor,
 * yalnızca gelen varsayılanlar sade. Şeritte kalan emojiler de gri çiziliyor
 * (.c4e-cat-icon), böylece kullanıcı ne seçerse seçsin tema tek parça kalıyor.
 */
export const DEFAULT_DYNAMIC_CATEGORIES: DynamicCategory[] = [
  { id: 'genel', name: 'Genel & Sohbet' },
  { id: 'yazilim', name: 'Yazılım & Kodlama' },
  { id: 'tasarim', name: 'Tasarım & UI' },
  { id: 'soru_cevap', name: 'Soru & Cevap' },
  { id: 'yapay_zeka', name: 'Yapay Zeka' },
  { id: 'proje_vitrini', name: 'Proje Vitrini' }
];

export function getStoredCategories(): DynamicCategory[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_DYNAMIC_CATEGORIES));
      return DEFAULT_DYNAMIC_CATEGORIES;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return DEFAULT_DYNAMIC_CATEGORIES;
  } catch {
    return DEFAULT_DYNAMIC_CATEGORIES;
  }
}

export function saveStoredCategories(categories: DynamicCategory[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(categories));
  } catch (err) {
    console.error('Failed to save categories to localStorage:', err);
  }
}

export function createSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[ğ]/g, 'g')
    .replace(/[ü]/g, 'u')
    .replace(/[ş]/g, 's')
    .replace(/[ı]/g, 'i')
    .replace(/[ö]/g, 'o')
    .replace(/[ç]/g, 'c')
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '') || `cat_${Date.now()}`;
}

export function addCustomCategory(name: string, icon = '🏷️', username?: string): DynamicCategory {
  const trimmed = name.trim();
  if (!trimmed) {
    return { id: 'genel', name: 'Genel & Sohbet' };
  }

  const existingList = getStoredCategories();
  const slug = createSlug(trimmed);

  // Check if exists
  const existing = existingList.find(
    (c) => c.id === slug || c.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (existing) {
    return existing;
  }

  const newCat: DynamicCategory = {
    id: slug,
    name: trimmed,
    icon: icon || '🏷️',
    created_by: username
  };

  const updatedList = [newCat, ...existingList];
  saveStoredCategories(updatedList);
  return newCat;
}
