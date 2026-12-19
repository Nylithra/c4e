import { createClient, SupabaseClient, User as SupabaseUser } from '@supabase/supabase-js';
import {
  UserProfile,
  Post,
  CodeSnippet,
  PostComment,
  Community,
  JobListing,
  JobApplication,
  NotificationItem,
  ClosedBetaSettings,
  SubscriptionPlan,
  BadgeDefinition,
  BadgeItem,
  PlatformSettings,
  ChatMessage,
  GitHubRepo,
  ChatGroup,
  GroupInvite,
  GroupMember,
  SystemErrorReport,
  PostReport,
  PostCategory,
  INITIAL_CATEGORIES,
  UserSubscriptionInfo
} from '../types';
import { sanitizeText, sanitizeUrl, verifyAdminAccess } from '../utils/securityHelper';
import { normalizeProfileTheme, sanitizeProfileTheme } from '../utils/themeHelper';
import { apiFetch, apiFetchJson, getAccessToken, setAccessTokenProvider } from './apiClient';
import { encryptE2EEMessage } from '../utils/e2eeHelper';
import { sendJobApplicationWebhook } from './webhookService';

// Local Storage Cache Keys
export const STORAGE_KEYS = {
  PROFILE: 'c4e_supabase_user_profile',
  POSTS: 'c4e_supabase_posts',
  DELETED_POSTS: 'c4e_deleted_post_ids_v2',
  COMMUNITIES: 'c4e_supabase_communities',
  JOB_LISTINGS: 'c4e_supabase_job_listings',
  DELETED_JOBS: 'c4e_deleted_job_ids_v2',
  ALERTED_NOTIFICATIONS: 'c4e_alerted_notification_ids',
  ALERTED_JOB_APPLICATIONS: 'c4e_alerted_job_applications',
  NOTIFICATIONS: 'c4e_supabase_notifications',
  MESSAGES: 'c4e_supabase_messages',
  GROUPS: 'c4e_supabase_groups',
  DELETED_GROUPS: 'c4e_deleted_group_ids_v2',
  /* Sohbet silme işaretleri: { [conversationId]: ISO tarih }. Bkz. clearConversationService. */
  CLEARED_CONVERSATIONS: 'c4e_cleared_conversations_v1',
  GROUP_INVITES: 'c4e_supabase_group_invites',
  SUPABASE_CUSTOM_URL: 'c4e_custom_supabase_url',
  SUPABASE_CUSTOM_KEY: 'c4e_custom_supabase_anon_key',
  GH_TOKEN: 'c4e_gh_access_token',
  LANG: 'c4e_lang',
  CLOSED_BETA: 'c4e_closed_beta_settings',
  SUBSCRIPTIONS: 'c4e_subscription_plans',
  BADGES: 'c4e_badge_definitions',
  PLATFORM: 'c4e_platform_settings',
  SYSTEM_ERROR_REPORTS: 'c4e_system_error_reports',
  POST_REPORTS: 'c4e_post_reports',
  CUSTOM_CATEGORIES: 'c4e_custom_categories',
  ANSWERED_JOB_APPLICATIONS: 'c4e_answered_job_apps',
  DONATIONS: 'c4e_bynogame_donations'
};

export function loadDeletedJobIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_JOBS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveDeletedJobId(jobId: string): void {
  if (!jobId) return;
  try {
    const current = loadDeletedJobIds();
    if (!current.includes(jobId)) {
      current.push(jobId);
      localStorage.setItem(STORAGE_KEYS.DELETED_JOBS, JSON.stringify(current));
    }
  } catch {}
}

export function isJobListingDeleted(jobId?: string): boolean {
  if (!jobId) return true;
  const deleted = loadDeletedJobIds();
  if (deleted.includes(jobId)) return true;

  try {
    const raw = localStorage.getItem(STORAGE_KEYS.JOB_LISTINGS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const found = parsed.some((j: any) => j && j.id === jobId);
        if (!found) {
          return true;
        }
      }
    }
  } catch {}

  return false;
}

export function isJobApplicationAnsweredOrRead(jobId: string, applicantUsername?: string): boolean {
  if (!jobId) return true;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ANSWERED_JOB_APPLICATIONS);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (list.includes(jobId)) return true;
    if (applicantUsername) {
      const key = `${jobId}_${applicantUsername.toLowerCase().trim()}`;
      if (list.includes(key)) return true;
    }
  } catch {}
  return false;
}

export function markJobApplicationAsAnswered(jobId: string, applicantUsername?: string): void {
  if (!jobId) return;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ANSWERED_JOB_APPLICATIONS);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const keysToAdd = [jobId];
    if (applicantUsername) {
      keysToAdd.push(`${jobId}_${applicantUsername.toLowerCase().trim()}`);
    }
    let changed = false;
    keysToAdd.forEach((k) => {
      if (!list.includes(k)) {
        list.push(k);
        changed = true;
      }
    });
    if (changed) {
      localStorage.setItem(STORAGE_KEYS.ANSWERED_JOB_APPLICATIONS, JSON.stringify(list));
    }
  } catch {}
}

export function hasNotificationBeenAlerted(notifId: string): boolean {
  if (!notifId) return false;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ALERTED_NOTIFICATIONS);
    const set: string[] = raw ? JSON.parse(raw) : [];
    return set.includes(notifId);
  } catch {
    return false;
  }
}

export function markNotificationAsAlerted(notifId: string): void {
  if (!notifId) return;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ALERTED_NOTIFICATIONS);
    const set: string[] = raw ? JSON.parse(raw) : [];
    if (!set.includes(notifId)) {
      set.push(notifId);
      if (set.length > 500) set.splice(0, set.length - 500);
      localStorage.setItem(STORAGE_KEYS.ALERTED_NOTIFICATIONS, JSON.stringify(set));
    }
  } catch {}
}

export function hasJobApplicationBeenAlerted(jobId: string, applicantUsername: string): boolean {
  if (!jobId || !applicantUsername) return false;
  const key = `${jobId}_${applicantUsername.toLowerCase().trim()}`;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ALERTED_JOB_APPLICATIONS);
    const list: string[] = raw ? JSON.parse(raw) : [];
    return list.includes(key);
  } catch {
    return false;
  }
}

export function markJobApplicationAsAlerted(jobId: string, applicantUsername: string): void {
  if (!jobId || !applicantUsername) return;
  const key = `${jobId}_${applicantUsername.toLowerCase().trim()}`;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ALERTED_JOB_APPLICATIONS);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (!list.includes(key)) {
      list.push(key);
      if (list.length > 500) list.splice(0, list.length - 500);
      localStorage.setItem(STORAGE_KEYS.ALERTED_JOB_APPLICATIONS, JSON.stringify(list));
    }
  } catch {}
}

export function getActiveSupabaseCredentials(): {
  url: string;
  anonKey: string;
  isCustom: boolean;
  envMismatch?: boolean;
  warning?: string;
} {
  let customUrl = '';
  let customKey = '';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      customUrl = localStorage.getItem(STORAGE_KEYS.SUPABASE_CUSTOM_URL) || '';
      customKey = localStorage.getItem(STORAGE_KEYS.SUPABASE_CUSTOM_KEY) || '';
    }
  } catch {}

  const envUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

  const isCustom = Boolean(customUrl.trim() && customKey.trim());
  const url = customUrl.trim() || envUrl;
  const anonKey = customKey.trim() || envKey;

  const envMismatch = Boolean(isCustom && envUrl && customUrl.trim().replace(/\/+$/, '') !== envUrl.replace(/\/+$/, ''));
  const warning = envMismatch
    ? `Dikkat: Tarayıcı yerel hafızasındaki Supabase URL (${customUrl}) ile proje ortam değişkeni (.env: ${envUrl}) farklı projelere işaret ediyor!`
    : undefined;

  return {
    url,
    anonKey,
    isCustom,
    envMismatch,
    warning
  };
}

export const getSupabaseConfig = getActiveSupabaseCredentials;

export function isValidSupabaseConfig(url: string, key: string): boolean {
  if (!url || !key) return false;
  if (!url.startsWith('https://') && !url.startsWith('http://')) return false;
  if (key.length < 20) return false; // Valid anon key check prevents "No API key found in request" errors
  return true;
}

let supabaseInstance: SupabaseClient | null = null;
let lastInitUrl = '';
let lastInitKey = '';

export function getSupabaseClient(): SupabaseClient | null {
  const { url, anonKey } = getActiveSupabaseCredentials();

  if (!isValidSupabaseConfig(url, anonKey)) {
    return null;
  }

  if (supabaseInstance && lastInitUrl === url && lastInitKey === anonKey) {
    return supabaseInstance;
  }

  try {
    supabaseInstance = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      },
      global: {
        headers: {
          apikey: anonKey,
          'X-Client-Info': 'code4ever-app'
        }
      }
    });
    lastInitUrl = url;
    lastInitKey = anonKey;
    return supabaseInstance;
  } catch (e) {
    console.warn('Supabase client initialization fallback to local storage:', e);
    return null;
  }
}

export function saveCustomSupabaseCredentials(url: string, anonKey: string): boolean {
  try {
    const cleanUrl = url.trim();
    const cleanKey = anonKey.trim();
    if (!cleanUrl && !cleanKey) {
      localStorage.removeItem(STORAGE_KEYS.SUPABASE_CUSTOM_URL);
      localStorage.removeItem(STORAGE_KEYS.SUPABASE_CUSTOM_KEY);
      supabaseInstance = null;
      lastInitUrl = '';
      lastInitKey = '';
      return true;
    }
    if (!isValidSupabaseConfig(cleanUrl, cleanKey)) {
      return false;
    }
    localStorage.setItem(STORAGE_KEYS.SUPABASE_CUSTOM_URL, cleanUrl);
    localStorage.setItem(STORAGE_KEYS.SUPABASE_CUSTOM_KEY, cleanKey);
    supabaseInstance = null;
    lastInitUrl = '';
    lastInitKey = '';
    getSupabaseClient();
    return true;
  } catch {
    return false;
  }
}

export const supabase = getSupabaseClient();

/**
 * Headers for the raw PostgREST fallbacks below.
 *
 * SECURITY: these fallbacks used to authenticate with the public anon key, which only ever
 * worked because the old RLS policies allowed anonymous writes. They now forward the signed-in
 * user's access token, so PostgREST applies the same Row Level Security as the JS client.
 */
async function supabaseRestHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const config = getSupabaseConfig();
  const token = await getAccessToken();
  return {
    apikey: config.anonKey,
    Authorization: `Bearer ${token || config.anonKey}`,
    ...extra
  };
}


/**
 * Registers the Supabase access-token provider used by `apiFetch` so every call to the
 * Code4Ever backend carries the signed-in user's session (the API now authenticates and
 * authorises requests instead of trusting whatever the browser sends).
 */
setAccessTokenProvider(async () => {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    return data.session?.access_token || null;
  } catch {
    return null;
  }
});

/**
 * Every profile column a browser is allowed to read — deliberately NOT `*`.
 *
 * `profiles.email` is withheld from the anon and authenticated roles by column-level grants
 * (see supabase_schema.sql), because row level security cannot restrict a single column and
 * a table-wide read let anyone with the public anon key harvest addresses. PostgREST
 * translates `select=*` into a read of every column, which that grant now refuses, so the
 * columns are listed explicitly instead.
 *
 * The signed-in user's own address still comes from the auth session (`user.email`), so
 * nothing in the UI needs it from here.
 */
export const PUBLIC_PROFILE_COLUMNS =
  'id,username,display_name,avatar_url,banner_url,bio,role,verified,website,' +
  'theme_color,accent_color,joined_communities,custom_fields,pinned_repos,badges,' +
  'integrations,is_admin,supporter_tier,profile_theme,saved_post_ids,' +
  'allow_group_invites,show_liked_posts,is_online,last_seen_at,created_at,updated_at,' +
  // KİMLİK BAĞLANTILARI. Bu liste açıkça sayıldığı için, sonradan eklenen bir sütun
  // buraya yazılmadıkça tarayıcıya HİÇ ulaşmaz. `github_username` tam olarak böyle
  // gözden kaçtı: bağlama sunucuda başarıyla yazılıyor ama istemci sütunu hiç
  // istemediği için `user.github_username` her zaman boş kalıyor, proje oluşturma
  // kapısı da herkese kapalı duruyordu. Yeni bir kimlik sütunu eklenirse buraya da
  // eklenmeli.
  'github_username,github_linked_at,jubbio_user_id,jubbio_username,jubbio_avatar_url,jubbio_linked_at';

/**
 * Bir tarayıcının okumasına izin verilen ilan sütunları — bilerek `*` DEĞİL.
 *
 * `job_listings.applications` anon ve authenticated rollerinden sütun düzeyinde
 * yetkiyle saklanıyor (bkz. supabase_schema.sql): dizideki her kayıt başvuranın
 * adını, yaşını, deneyimini ve yazdığı açıklamayı taşıyor, ilan satırı ise herkese
 * açık. PostgREST `select=*`'i her sütunun okunmasına çeviriyor ve o yetki artık
 * bunu reddediyor, bu yüzden sütunlar tek tek yazılıyor.
 *
 * Başvuruları görmesi gerekenler onları `job_applications` tablosundan alıyor;
 * oradaki politika erişimi başvurana, ilan sahibine ve yöneticiye sınırlıyor.
 */
export const PUBLIC_JOB_LISTING_COLUMNS =
  'id,type,title,description,quota,author,author_id,status,' +
  'applied_by,applications_count,created_at';

/**
 * supabase-js infers the row shape from a STRING LITERAL select, so a runtime-built column
 * list degrades to an error type. The cast tells it to type the result as a full row, which
 * is accurate: this selects every column except `email`, and no caller reads `email` here.
 */
const PROFILE_SELECT = PUBLIC_PROFILE_COLUMNS as '*';

export const DEFAULT_USER: UserProfile = {
  id: '',
  username: '',
  display_name: '',
  avatar_url: '',
  banner_url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&auto=format&fit=crop&q=80',
  bio: '',
  role: 'Geliştirici',
  verified: false,
  theme_color: '#09090b',
  accent_color: '#3b82f6',
  joined_communities: [],
  custom_fields: {
    github: 'github.com',
    location: 'Türkiye'
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString()
};

// -------------------------------------------------------------
// AUTHENTICATION (SUPABASE OAUTH & SESSION)
// -------------------------------------------------------------

export async function signInWithGitHubSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.auth.signInWithOAuth({
      provider: 'github',
      options: {
        redirectTo: window.location.origin
      }
    });
    if (error) throw error;
  } else {
    // Demo / fallback mode if Supabase URL is not yet configured
    const demoUser: UserProfile = {
      ...DEFAULT_USER,
      id: `usr_${Date.now()}`,
      username: 'c4e_developer',
      display_name: 'C4E Developer',
      avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
      bio: 'Code4Ever topluluk üyesi ve açık kaynak geliştiricisi.',
      role: 'Geliştirici',
      verified: false
    };
    saveStoredProfile(demoUser);
    window.location.reload();
  }
}

export async function logoutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    await client.auth.signOut();
  }
  localStorage.removeItem(STORAGE_KEYS.PROFILE);
  localStorage.removeItem(STORAGE_KEYS.GH_TOKEN);
}

export function formatSupabaseUserToProfile(user: SupabaseUser): UserProfile {
  const metadata = user.user_metadata || {};
  const username =
    metadata.user_name ||
    metadata.preferred_username ||
    metadata.name?.toLowerCase().replace(/\s+/g, '_') ||
    user.email?.split('@')[0] ||
    'developer';

  return {
    id: user.id,
    username: username.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
    display_name: metadata.full_name || metadata.name || username,
    avatar_url: metadata.avatar_url || metadata.picture || `https://unavatar.io/github/${username}`,
    banner_url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&auto=format&fit=crop&q=80',
    bio: metadata.bio || 'Ben Code4Ever Kullanıyorum!',
    role: 'Açık Kaynak Geliştirici',
    verified: false,
    email: user.email || undefined,
    joined_communities: [],
    custom_fields: {
      github: `github.com/${username}`,
      location: 'Türkiye'
    },
    created_at: user.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

export async function getOrFormatUserProfile(user: SupabaseUser): Promise<UserProfile> {
  const defaultProfile = formatSupabaseUserToProfile(user);
  const client = getSupabaseClient();

  if (client) {
    try {
      const { data, error } = await client
        .from('profiles')
        .select(PROFILE_SELECT)
        .eq('id', user.id)
        .maybeSingle();

      if (data && !error) {
        const localStored = loadStoredProfile();
        const fallbackWebsite = (localStored?.id === user.id || localStored?.username === defaultProfile.username)
          ? (localStored?.website || localStored?.custom_fields?.website)
          : undefined;
        const fallbackPinned = (localStored?.id === user.id || localStored?.username === defaultProfile.username)
          ? ((localStored?.pinned_repos && localStored.pinned_repos.length > 0)
              ? localStored.pinned_repos
              : (localStored?.custom_fields?.pinned_repos && Array.isArray(localStored.custom_fields.pinned_repos))
              ? localStored.custom_fields.pinned_repos
              : [])
          : [];

        let remoteWebsite = data.website || data.custom_fields?.website || defaultProfile.website;
        if (!remoteWebsite && fallbackWebsite) {
          remoteWebsite = fallbackWebsite;
        }

        let rawDataPinned = data.pinned_repos;
        if (typeof rawDataPinned === 'string') {
          try { rawDataPinned = JSON.parse(rawDataPinned); } catch {}
        }
        let rawCfPinned = data.custom_fields?.pinned_repos;
        if (typeof rawCfPinned === 'string') {
          try { rawCfPinned = JSON.parse(rawCfPinned); } catch {}
        }

        const remotePinned = (Array.isArray(rawDataPinned) && rawDataPinned.length > 0)
          ? rawDataPinned
          : (Array.isArray(rawCfPinned) && rawCfPinned.length > 0)
          ? rawCfPinned
          : (fallbackPinned.length > 0 ? fallbackPinned : defaultProfile.pinned_repos || []);

        const mergedProfile = normalizeProfile({
          ...defaultProfile,
          ...data,
          website: remoteWebsite,
          pinned_repos: remotePinned,
          custom_fields: {
            ...(defaultProfile.custom_fields || {}),
            ...(data.custom_fields || {}),
            website: remoteWebsite || '',
            pinned_repos: remotePinned
          },
          id: user.id
        });

        // Ensure badges are preserved from local stored profile if remote had none
        if ((!mergedProfile.badges || mergedProfile.badges.length === 0) && localStored && (localStored.id === user.id || localStored.username === defaultProfile.username)) {
          if (Array.isArray(localStored.badges) && localStored.badges.length > 0) {
            mergedProfile.badges = localStored.badges;
            if (mergedProfile.custom_fields) {
              mergedProfile.custom_fields.badges = localStored.badges;
            }
          }
        }

        return mergedProfile;
      } else {
        // Insert initial profile to Supabase PostgreSQL
        await client.from('profiles').upsert({
          id: user.id,
          username: defaultProfile.username,
          display_name: defaultProfile.display_name,
          avatar_url: defaultProfile.avatar_url,
          banner_url: defaultProfile.banner_url,
          bio: defaultProfile.bio,
          role: defaultProfile.role,
          verified: defaultProfile.verified,
          email: defaultProfile.email,
          custom_fields: defaultProfile.custom_fields || {},
          created_at: defaultProfile.created_at,
          updated_at: defaultProfile.updated_at
        });
      }
    } catch (err) {
      console.warn('Supabase profile fetch error:', err);
    }
  }

  const localStored = loadStoredProfile();
  if (localStored && localStored.id === user.id) {
    return { ...defaultProfile, ...localStored };
  }

  saveStoredProfile(defaultProfile);
  return defaultProfile;
}

// -------------------------------------------------------------
// POSTS (FEED & CODE SNIPPETS)
// -------------------------------------------------------------

export const INITIAL_POSTS: Post[] = [];

export function loadDeletedPostIds(): Set<string> {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.DELETED_POSTS);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch {}
  return new Set();
}

export function saveDeletedPostId(postId: string): void {
  try {
    const set = loadDeletedPostIds();
    set.add(postId);
    localStorage.setItem(STORAGE_KEYS.DELETED_POSTS, JSON.stringify(Array.from(set)));
  } catch {}
}

export function normalizePostCodeSnippet(snippet: any, codeLanguage?: string): CodeSnippet | undefined {
  if (!snippet) return undefined;

  if (typeof snippet === 'object') {
    const code = typeof snippet.code === 'string' ? snippet.code : '';
    if (!code && !snippet.title) return undefined;
    return {
      title: snippet.title || 'Snippet',
      language: snippet.language || codeLanguage || 'Code',
      code: code
    };
  }

  if (typeof snippet === 'string') {
    const trimmed = snippet.trim();
    if (!trimmed) return undefined;

    // Try parsing stringified JSON
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') {
          const code = typeof parsed.code === 'string' ? parsed.code : (typeof parsed === 'string' ? parsed : '');
          if (code || parsed.title) {
            return {
              title: parsed.title || 'Snippet',
              language: parsed.language || codeLanguage || 'Code',
              code: code
            };
          }
        }
      } catch {}
    }

    return {
      title: 'Snippet',
      language: codeLanguage || 'Code',
      code: trimmed
    };
  }

  return undefined;
}

export function normalizePost(post: any): Post {
  if (!post || typeof post !== 'object') return post;
  const snippet = normalizePostCodeSnippet(post.code_snippet, (post as any).code_language);
  return {
    ...post,
    code_snippet: snippet,
    category: post.category || 'general',
    category_name: post.category_name || 'Genel & Sohbet'
  };
}

export function loadStoredPosts(): Post[] {
  const data = localStorage.getItem(STORAGE_KEYS.POSTS);
  const deletedIds = loadDeletedPostIds();
  if (data) {
    try {
      const parsed: Post[] = JSON.parse(data);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((p) => p && p.id && !(p as any).is_deleted && !deletedIds.has(p.id))
          .map((p) => normalizePost(p));
      }
    } catch {
      // Fallback
    }
  }
  return [];
}

export function saveStoredPosts(posts: Post[]): void {
  const deletedIds = loadDeletedPostIds();
  const clean = (posts || [])
    .filter((p) => p && p.id && !(p as any).is_deleted && !deletedIds.has(p.id))
    .map((p) => normalizePost(p));
  localStorage.setItem(STORAGE_KEYS.POSTS, JSON.stringify(clean));
}

export async function syncDeletedPostsFromServer(): Promise<Set<string>> {
  const localSet = loadDeletedPostIds();
  try {
    const res = await fetch('/api/posts/deleted');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.deleted_ids)) {
        data.deleted_ids.forEach((id: string) => {
          if (id) {
            localSet.add(id);
            saveDeletedPostId(id);
          }
        });
      }
    }
  } catch {}
  return localSet;
}

export function subscribeToPosts(onUpdate: (posts: Post[]) => void): () => void {
  const client = getSupabaseClient();

  const refreshAndFilter = async (remotePosts: Post[]) => {
    const deletedIds = await syncDeletedPostsFromServer();
    const localPosts = loadStoredPosts();

    // Map by post ID to deduplicate and preserve non-persisted recent local posts
    const postsMap = new Map<string, Post>();

    // 1. Load remote posts
    (remotePosts || []).forEach((p) => {
      if (p && p.id && !(p as any).is_deleted && (p as any).content !== '[DELETED]' && !deletedIds.has(p.id)) {
        postsMap.set(p.id, normalizePost(p));
      }
    });

    // 2. Preserve any very recently created local posts (< 5 minutes old) not yet indexed in remote
    const now = Date.now();
    localPosts.forEach((lp) => {
      if (lp && lp.id && !postsMap.has(lp.id) && !deletedIds.has(lp.id) && !(lp as any).is_deleted) {
        const postTime = new Date(lp.created_at || '').getTime();
        if (!isNaN(postTime) && now - postTime < 5 * 60 * 1000) {
          postsMap.set(lp.id, normalizePost(lp));
        }
      }
    });

    const clean = Array.from(postsMap.values()).sort(
      (a, b) => new Date(b.created_at || '').getTime() - new Date(a.created_at || '').getTime()
    );

    saveStoredPosts(clean);
    onUpdate(clean);
  };

  const fetchRemote = async () => {
    if (client) {
      try {
        const { data, error } = await client
          .from('posts')
          .select('*')
          .order('created_at', { ascending: false });
        if (!error && Array.isArray(data)) {
          refreshAndFilter(data as Post[]);
        }
      } catch {}
    }
  };

  // 1. Initial Load from Local Cache
  const initialLocal = loadStoredPosts();
  onUpdate(initialLocal);

  // 2. Fetch latest from Server / Supabase
  syncDeletedPostsFromServer().then(() => {
    fetchRemote();
  });

  // 3. Same-window broadcast event listener
  const handleLocalBroadcast = (e: any) => {
    if (e.detail?.post) {
      const incomingPost = e.detail.post as Post;
      const current = loadStoredPosts();
      const updated = [incomingPost, ...current.filter((p) => p.id !== incomingPost.id)];
      saveStoredPosts(updated);
      onUpdate(updated);
    }
  };
  window.addEventListener('c4e_post_broadcast', handleLocalBroadcast);

  // 4. Multi-tab storage event listener
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEYS.POSTS) {
      onUpdate(loadStoredPosts());
    }
  };
  window.addEventListener('storage', handleStorage);

  if (!client) {
    return () => {
      window.removeEventListener('c4e_post_broadcast', handleLocalBroadcast);
      window.removeEventListener('storage', handleStorage);
    };
  }

  // 5. Realtime subscription via Supabase Channels (Postgres changes + Broadcast)
  const channel = client
    .channel('public:posts')
    .on('broadcast', { event: 'new_post' }, ({ payload }) => {
      if (payload && (payload as Post).id) {
        const incoming = payload as Post;
        const current = loadStoredPosts();
        const updated = [incoming, ...current.filter((p) => p.id !== incoming.id)];
        saveStoredPosts(updated);
        onUpdate(updated);
      }
    })
    .on('broadcast', { event: 'delete_post' }, ({ payload }) => {
      if (payload?.id) {
        saveDeletedPostId(payload.id);
        const current = loadStoredPosts().filter((p) => p.id !== payload.id);
        saveStoredPosts(current);
        onUpdate(current);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, async (payload: any) => {
      try {
        if (payload?.eventType === 'DELETE') {
          const deletedId = payload.old?.id;
          if (deletedId) {
            saveDeletedPostId(deletedId);
            const current = loadStoredPosts().filter((p) => p.id !== deletedId);
            saveStoredPosts(current);
            onUpdate(current);
            return;
          }
        }

        if (payload?.eventType === 'UPDATE' && (payload.new?.is_deleted || payload.new?.content === '[DELETED]')) {
          const deletedId = payload.new?.id;
          if (deletedId) {
            saveDeletedPostId(deletedId);
            const current = loadStoredPosts().filter((p) => p.id !== deletedId);
            saveStoredPosts(current);
            onUpdate(current);
            return;
          }
        }

        fetchRemote();
      } catch (e) {
        console.warn('Realtime post refresh error:', e);
      }
    })
    .subscribe();

  // 6. Active background poller to ensure continuous real-time sync across different users
  const pollInterval = setInterval(() => {
    fetchRemote();
  }, 4000);

  // Listen to window post deletion event
  const handleLocalDeleted = (e: Event) => {
    const customEvent = e as CustomEvent<{ postId?: string }>;
    if (customEvent.detail?.postId) {
      onUpdate(loadStoredPosts());
    }
  };
  window.addEventListener('c4e_post_deleted', handleLocalDeleted);

  return () => {
    clearInterval(pollInterval);
    window.removeEventListener('c4e_post_broadcast', handleLocalBroadcast);
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener('c4e_post_deleted', handleLocalDeleted);
    client.removeChannel(channel);
  };
}

/**
 * Sunucu tarafı kod araması.
 *
 * NEDEN SUNUCUDA: Keşfet ekranı zaten kod parçacıklarında arıyordu, ama yalnızca o an
 * belleğe yüklenmiş gönderiler içinde. Yani "useEffect" araması, akışta duran son birkaç
 * düzine gönderiyi tarıyordu — veritabanındakilerin tamamını değil. Bu sorgu Postgres'in
 * tam metin indeksine (posts.search_vector, GIN) gider ve arşivin tümünü kapsar.
 *
 * NEDEN YENİ BİR SUNUCU UCU YOK: sorgu, çağıranın KENDİ oturum belirteciyle PostgREST'e
 * gider, yani `posts` SELECT politikası aynen uygulanır. Gizli topluluk gönderileri üyesi
 * olmayana dönmez; bu gerçek PostgreSQL üzerinde doğrulandı (yabancı 2 sonuç, üye 3).
 * Servis rolüyle çalışan bir arama ucu yazmak, bu güvenceyi elle yeniden kurmak zorunda
 * kalırdı ve sızıntı için yeni bir yüzey açardı.
 */

/**
 * Aramanın döndürdüğü sütunlar. search_vector kasten DIŞARIDA: her satırda kilobaytlarca
 * indeks verisi taşımak ağ trafiğini boşuna şişirir, arayüz onu hiç kullanmaz.
 */
const POST_SELECT =
  'id,author,content,category,category_name,code_snippet,code_language,media_url,media_type,' +
  'project_card,community_id,community_name,community_handle,likes_count,liked_by,' +
  'comments_count,comments,reposts_count,reposted_by,bookmarked_by,is_pinned,is_deleted,created_at';

export type CodeSearchScope = 'all' | 'code';

export interface CodeSearchOptions {
  /** Boş bırakılırsa tüm diller. */
  language?: string;
  /** 'code' yalnızca kod parçacığı içeren gönderileri döndürür. */
  scope?: CodeSearchScope;
  limit?: number;
}

export interface CodeSearchResult {
  posts: Post[];
  /** Arama sunucuya ulaşamadıysa çağıran yerel aramaya düşebilsin diye. */
  ok: boolean;
  error?: string;
}

// Saf fonksiyon kendi modülünde: tarayıcıya bağlı bir şey içermediği için Node altında
// doğrudan sınanabiliyor ve ürettiği sorgu gerçek PostgreSQL'e verilerek doğrulanıyor.
export { buildSearchQuery, foldForSearch } from '../utils/searchQuery';
import { buildSearchQuery as toTsQuery } from '../utils/searchQuery';

export async function searchPostsOnServer(
  rawQuery: string,
  options: CodeSearchOptions = {}
): Promise<CodeSearchResult> {
  const client = getSupabaseClient();
  const tsquery = toTsQuery(rawQuery);
  if (!client || !tsquery) return { posts: [], ok: false, error: 'not_configured' };

  const limit = Math.min(Math.max(Number(options.limit) || 40, 1), 100);

  try {
    let request = client
      .from('posts')
      .select(POST_SELECT)
      .textSearch('search_vector', tsquery, { config: 'simple' })
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (options.language) request = request.eq('code_language', options.language);
    if (options.scope === 'code') request = request.not('code_snippet', 'is', null);

    const { data, error } = await request;
    if (error) return { posts: [], ok: false, error: error.message };

    return { posts: (data || []).map(normalizePost), ok: true };
  } catch (err: any) {
    return { posts: [], ok: false, error: err?.message || String(err) };
  }
}

export const ALLOWED_POST_COLUMNS = new Set([

  'id',
  'author',
  'content',
  'category',
  'category_name',
  'code_snippet',
  'code_language',
  'media_url',
  'media_type',
  'project_card',
  'community_id',
  'community_name',
  'community_handle',
  'likes_count',
  'liked_by',
  'comments_count',
  'comments',
  'reposts_count',
  'reposted_by',
  'bookmarked_by',
  'is_pinned',
  'is_deleted',
  'created_at'
]);

/**
 * YALNIZCA EKLEME YAPAN YAZMA YOLU.
 *
 * `resilientSupabaseUpsert` adı üstünde UPSERT yapıyor. PostgREST bunu
 * `INSERT ... ON CONFLICT DO UPDATE` diye çeviriyor ve Postgres o ifade için satırda
 * **UPDATE** yetkisi arıyor — çakışma olmasa bile.
 *
 * Şikâyet tablolarında UPDATE politikası bilerek yalnızca yöneticide:
 *   post_reports_update_admin / system_error_reports_update_admin
 * Yani sıradan bir üye şikâyet gönderdiğinde RLS yazmayı reddediyordu. Kayıt yerel
 * kopyada duruyordu, bu yüzden şikâyet eden kendi ekranında görüyor ama MODERASYONA
 * HİÇ DÜŞMÜYORDU. "Gönderi şikâyeti düşmüyor" tam olarak buydu.
 *
 * Şikâyet kimlikleri her gönderimde yeniden üretiliyor; birleştirilecek bir şey yok.
 * Düz INSERT doğru yazma biçimi ve yalnızca INSERT politikasını istiyor — onu da
 * şikâyet eden karşılıyor. 23505 (aynı kimlik zaten var) tekrar gönderim demek,
 * başarı sayılıyor.
 */
export async function resilientSupabaseInsert(
  table: string,
  payload: Record<string, any>,
  maxRetries = 4
): Promise<{ success: boolean; data?: any; error?: string }> {
  const client = getSupabaseClient();
  const config = getSupabaseConfig();
  const currentPayload = { ...payload };

  if (client) {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const { data, error } = await client.from(table).insert(currentPayload).select();
      if (!error) return { success: true, data };
      if ((error as any).code === '23505') return { success: true };

      const missingCol = (error.message || '').match(/Could not find the '([^']+)' column/i)?.[1];
      if (missingCol && Object.prototype.hasOwnProperty.call(currentPayload, missingCol)) {
        delete currentPayload[missingCol];
        continue;
      }
      return { success: false, error: error.message || 'bilinmeyen veritabanı hatası' };
    }
    return { success: false, error: 'şema uyumsuzluğu: deneme hakkı bitti' };
  }

  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      const response = await fetch(`${cleanUrl}/rest/v1/${table}`, {
        method: 'POST',
        headers: await supabaseRestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(currentPayload)
      });
      if (response.ok) return { success: true };
      const errText = await response.text().catch(() => '');
      if (errText.includes('23505')) return { success: true };
      return { success: false, error: errText.slice(0, 300) || `HTTP ${response.status}` };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  }

  return { success: false, error: 'Supabase bağlantısı yok' };
}

/**
 * Executes a Supabase table mutation with automatic adaptive schema retry.
 * If PostgREST fails with error 'Could not find the '<column>' column of '<table>' in the schema cache',
 * it automatically identifies the un-migrated column, strips it from the payload, and retries the mutation.
 */
export async function resilientSupabaseUpsert(
  table: string,
  payload: Record<string, any>,
  maxRetries = 4
): Promise<{ success: boolean; data?: any; error?: string }> {
  const client = getSupabaseClient();
  const config = getSupabaseConfig();
  const currentPayload = { ...payload };

  if (client) {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const { data, error } = await client.from(table).upsert(currentPayload);
        if (!error) {
          return { success: true, data };
        }

        const errMsg = error.message || '';
        // Check for PGRST204 missing column in schema cache error
        const missingColMatch = errMsg.match(/Could not find the '([^']+)' column/i);
        if (missingColMatch && missingColMatch[1] && currentPayload.hasOwnProperty(missingColMatch[1])) {
          const missingCol = missingColMatch[1];
          console.warn(`[Supabase Auto-Recovery] Table '${table}' schema cache missing column '${missingCol}'. Stripping and retrying.`);
          delete currentPayload[missingCol];
          continue;
        }

        // Other database error
        return { success: false, error: errMsg };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  }

  // REST Fallback with sanitized payload
  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      const response = await fetch(`${cleanUrl}/rest/v1/${table}`, {
        method: 'POST',
        headers: await supabaseRestHeaders({
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        }),
        body: JSON.stringify(currentPayload)
      });

      if (response.ok) {
        return { success: true };
      } else {
        const errText = await response.text().catch(() => '');
        // If REST also fails on missing column, retry once stripped
        const missingColMatch = errText.match(/Could not find the '([^']+)' column/i);
        if (missingColMatch && missingColMatch[1] && currentPayload.hasOwnProperty(missingColMatch[1])) {
          delete currentPayload[missingColMatch[1]];
          const retryRes = await fetch(`${cleanUrl}/rest/v1/${table}`, {
            method: 'POST',
            headers: await supabaseRestHeaders({
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates'
            }),
            body: JSON.stringify(currentPayload)
          });
          if (retryRes.ok) return { success: true };
        }
      }
    } catch {}
  }

  return { success: false, error: 'Supabase client and REST fallback failed' };
}

function extractMissingColumn(errMsg: string): string | null {
  if (!errMsg) return null;
  // PostgREST schema cache: Could not find the 'xyz' column of 'table' in the schema cache
  const m1 = errMsg.match(/Could not find the '([^']+)' column/i);
  if (m1 && m1[1]) return m1[1];

  // PostgREST alternate: Could not find the column 'xyz'
  const m2 = errMsg.match(/Could not find the column '([^']+)'/i);
  if (m2 && m2[1]) return m2[1];

  // Postgres relation column error: column "xyz" of relation "table" does not exist
  const m3 = errMsg.match(/column\s+"?([a-zA-Z0-9_]+)"?\s+of\s+relation/i);
  if (m3 && m3[1]) return m3[1];

  // Postgres column does not exist: column "xyz" does not exist
  const m4 = errMsg.match(/column\s+"?([a-zA-Z0-9_]+)"?\s+does not exist/i);
  if (m4 && m4[1]) return m4[1];

  // Table.column does not exist: column table.xyz does not exist
  const m5 = errMsg.match(/column\s+[a-zA-Z0-9_]+\.([a-zA-Z0-9_]+)\s+does not exist/i);
  if (m5 && m5[1]) return m5[1];

  return null;
}

export async function resilientSupabaseUpdate(
  table: string,
  matchColumn: string,
  matchValue: any,
  updateData: Record<string, any>,
  maxRetries = 5
): Promise<{ success: boolean; data?: any; error?: string }> {
  const client = getSupabaseClient();
  const config = getSupabaseConfig();
  const currentUpdate = { ...updateData };

  if (client) {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const { data, error } = await client.from(table).update(currentUpdate).eq(matchColumn, matchValue).select();
        if (!error) {
          // If no rows were updated, row might not exist in Supabase yet, attempt upsert
          if (Array.isArray(data) && data.length === 0) {
            const upsertPayload = { ...currentUpdate, [matchColumn]: matchValue };
            await client.from(table).upsert(upsertPayload, { onConflict: matchColumn });
          }
          return { success: true, data };
        }

        const errMsg = error.message || '';
        const missingCol = extractMissingColumn(errMsg);
        if (missingCol && currentUpdate.hasOwnProperty(missingCol)) {
          console.warn(`[Supabase Auto-Recovery] Table '${table}' missing column '${missingCol}'. Stripping from update.`);
          delete currentUpdate[missingCol];
          if (Object.keys(currentUpdate).length === 0) return { success: true };
          continue;
        }

        return { success: false, error: errMsg };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  }

  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      const response = await fetch(`${cleanUrl}/rest/v1/${table}?${matchColumn}=eq.${encodeURIComponent(matchValue)}`, {
        method: 'PATCH',
        headers: await supabaseRestHeaders({
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        }),
        body: JSON.stringify(currentUpdate)
      });
      if (response.ok) {
        return { success: true };
      }
    } catch {}
  }

  return { success: false, error: 'Supabase update failed' };
}

export async function createPostInSupabase(post: Post): Promise<{ success: boolean; error?: string; post: Post }> {
  const normalizedPost = normalizePost(post);
  const current = loadStoredPosts();
  const updated = [normalizedPost, ...current.filter((p) => p.id !== normalizedPost.id)];
  saveStoredPosts(updated);

  // Dispatch instant event in the active window
  try {
    window.dispatchEvent(new CustomEvent('c4e_post_broadcast', { detail: { post: normalizedPost } }));
  } catch {}

  const client = getSupabaseClient();
  if (client) {
    try {
      client.channel('public:posts').send({
        type: 'broadcast',
        event: 'new_post',
        payload: normalizedPost
      });
    } catch {}
  }

  const snippetCode = normalizedPost.code_snippet?.code || null;
  const snippetLang = normalizedPost.code_snippet?.language || (normalizedPost as any).code_language || null;
  const snippetPayload = normalizedPost.code_snippet
    ? JSON.stringify({
        title: normalizedPost.code_snippet.title || 'Snippet',
        language: snippetLang || 'Code',
        code: snippetCode || ''
      })
    : null;

  const payload: Record<string, any> = {
    id: normalizedPost.id,
    author: normalizedPost.author,
    content: sanitizeText(normalizedPost.content, 5000),
    category: normalizedPost.category || 'general',
    category_name: normalizedPost.category_name || 'Genel & Sohbet',
    code_snippet: snippetPayload,
    code_language: snippetLang || null,
    media_url: normalizedPost.media_url || null,
    media_type: normalizedPost.media_type || null,
    project_card: normalizedPost.project_card || null,
    community_id: normalizedPost.community_id || null,
    community_name: normalizedPost.community_name || null,
    community_handle: normalizedPost.community_handle || null,
    likes_count: Number(normalizedPost.likes_count) || 0,
    liked_by: normalizedPost.liked_by || [],
    comments_count: Number(normalizedPost.comments_count) || 0,
    comments: normalizedPost.comments || [],
    reposts_count: Number(normalizedPost.reposts_count) || 0,
    reposted_by: normalizedPost.reposted_by || [],
    bookmarked_by: normalizedPost.bookmarked_by || [],
    is_pinned: Boolean((normalizedPost as any).is_pinned),
    is_deleted: false,
    created_at: normalizedPost.created_at || new Date().toISOString()
  };

  const result = await resilientSupabaseUpsert('posts', payload);
  if (!result.success && result.error) {
    console.warn('Supabase post creation notice:', result.error);
  }
  return { success: result.success, error: result.error, post: normalizedPost };
}

export async function updatePostInSupabase(postId: string, updateData: Partial<Post>): Promise<{ success: boolean; error?: string }> {
  const current = loadStoredPosts();
  const updated = current.map((p) => (p.id === postId ? normalizePost({ ...p, ...updateData }) : p));
  saveStoredPosts(updated);

  // Sanitize updateData - strip client-only properties like is_liked, is_reposted, is_bookmarked, time_ago
  const sanitizedUpdate: Record<string, any> = {};
  for (const [key, val] of Object.entries(updateData)) {
    if (ALLOWED_POST_COLUMNS.has(key)) {
      if (key === 'code_snippet') {
        const normSnippet = normalizePostCodeSnippet(val, (updateData as any)?.code_language);
        sanitizedUpdate.code_snippet = normSnippet ? JSON.stringify(normSnippet) : null;
        if (normSnippet?.language) {
          sanitizedUpdate.code_language = normSnippet.language;
        }
      } else {
        sanitizedUpdate[key] = val;
      }
    }
  }

  if (Object.keys(sanitizedUpdate).length === 0) return { success: true };

  return resilientSupabaseUpdate('posts', 'id', postId, sanitizedUpdate);
}

export async function deletePostInSupabase(postId: string, requestingUser?: UserProfile): Promise<boolean> {
  // 1. Immediately register in persistent deleted blacklist
  saveDeletedPostId(postId);

  const current = loadStoredPosts();
  const target = current.find((p) => p.id === postId);

  // Authorization Check
  if (target && requestingUser) {
    const isAuthor =
      (target.author?.username || '').toLowerCase() === (requestingUser.username || '').toLowerCase() ||
      ((target.author as any)?.id && requestingUser.id && (target.author as any).id === requestingUser.id);
    const isAdmin = verifyAdminAccess(requestingUser);
    if (!isAuthor && !isAdmin) {
      console.warn('Post deletion blocked: Not author and not admin');
      return false;
    }
  }

  // 2. Remove immediately from local storage cache
  const updated = current.filter((p) => p.id !== postId);
  saveStoredPosts(updated);

  // 3. Dispatch broadcast event for instantaneous UI sync across components/tabs
  try {
    window.dispatchEvent(new CustomEvent('c4e_post_deleted', { detail: { postId } }));
  } catch {}

  const client = getSupabaseClient();

  // 4. Server-Side Synchronized Delete Relay (Broadcasts to all devices & deletes in backend).
  //    The relay authenticates with the caller's own session token; it no longer receives
  //    Supabase credentials from the browser, and the backend enforces ownership via RLS.
  apiFetch('/api/posts/delete', { method: 'POST', json: { postId } }).catch(() => {});

  // 5. Direct Supabase delete using the signed-in session (Row Level Security decides).
  if (client) {
    try {
      const { error } = await client.from('posts').delete().eq('id', postId);
      if (error) {
        // Fallback soft-delete in case the DELETE policy is stricter than UPDATE.
        await client.from('posts').update({ is_deleted: true, content: '[DELETED]' } as any).eq('id', postId);
      }
    } catch (err) {
      console.warn('Supabase post delete network error:', err);
    }
  }

  return true;
}

export interface SupabaseTableStatus {
  connected: boolean;
  url: string;
  hasAnonKey: boolean;
  tables: {
    posts: boolean | 'checking';
    profiles: boolean | 'checking';
    communities: boolean | 'checking';
    job_listings: boolean | 'checking';
    job_applications: boolean | 'checking';
    messages: boolean | 'checking';
    system_error_reports?: boolean | 'checking';
    post_reports?: boolean | 'checking';
  };
  error?: string;
}

export async function checkSupabaseTablesStatus(): Promise<SupabaseTableStatus> {
  const client = getSupabaseClient();
  const config = getSupabaseConfig();

  if (!client) {
    return {
      connected: false,
      url: config.url || '',
      hasAnonKey: Boolean(config.anonKey),
      tables: {
        posts: false,
        profiles: false,
        communities: false,
        job_listings: false,
        job_applications: false,
        messages: false,
        system_error_reports: false,
        post_reports: false
      },
      error: 'Supabase URL veya Anon Key tanımlanmamış.'
    };
  }

  const checkTable = async (table: string): Promise<boolean> => {
    try {
      const { error } = await client.from(table).select('*', { count: 'exact', head: true }).limit(1);
      return !error || error.code === 'PGRST116';
    } catch {
      return false;
    }
  };

  try {
    const [posts, profiles, communities, job_listings, job_applications, messages, system_error_reports, post_reports] = await Promise.all([
      checkTable('posts'),
      checkTable('profiles'),
      checkTable('communities'),
      checkTable('job_listings'),
      checkTable('job_applications'),
      checkTable('messages'),
      checkTable('system_error_reports'),
      checkTable('post_reports')
    ]);

    const isConnected = posts || profiles || communities || job_listings || job_applications || messages || system_error_reports || post_reports;

    return {
      connected: isConnected,
      url: config.url,
      hasAnonKey: Boolean(config.anonKey),
      tables: {
        posts,
        profiles,
        communities,
        job_listings,
        job_applications,
        messages,
        system_error_reports,
        post_reports
      }
    };
  } catch (err: any) {
    return {
      connected: false,
      url: config.url,
      hasAnonKey: Boolean(config.anonKey),
      tables: {
        posts: false,
        profiles: false,
        communities: false,
        job_listings: false,
        job_applications: false,
        messages: false,
        system_error_reports: false,
        post_reports: false
      },
      error: err?.message || 'Bağlantı testi başarısız oldu.'
    };
  }
}

// -------------------------------------------------------------
// COMMUNITIES
// -------------------------------------------------------------

export const INITIAL_COMMUNITIES: Community[] = [];

export function loadStoredCommunities(): Community[] {
  const data = localStorage.getItem(STORAGE_KEYS.COMMUNITIES);
  if (data) {
    try {
      const parsed: Community[] = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Fallback
    }
  }
  return [];
}

export function saveStoredCommunities(communities: Community[]): void {
  localStorage.setItem(STORAGE_KEYS.COMMUNITIES, JSON.stringify(communities));
}

export function subscribeToCommunities(onUpdate: (communities: Community[]) => void): () => void {
  const client = getSupabaseClient();
  if (!client) {
    onUpdate(loadStoredCommunities());
    return () => {};
  }

  client
    .from('communities')
    .select('*')
    .then(({ data, error }) => {
      if (!error && Array.isArray(data)) {
        saveStoredCommunities(data as Community[]);
        onUpdate(data as Community[]);
      } else {
        onUpdate(loadStoredCommunities());
      }
    });

  const channel = client
    .channel('public:communities')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'communities' }, async () => {
      const { data } = await client.from('communities').select('*');
      if (data) {
        saveStoredCommunities(data as Community[]);
        onUpdate(data as Community[]);
      }
    })
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}

export const ALLOWED_COMMUNITY_COLUMNS = new Set([
  'id',
  'is_private',
  'name',
  'handle',
  'avatar_url',
  'banner_url',
  'description',
  'members_count',
  'created_by',
  'creator_username',
  'api_key',
  'created_at',
  'updated_at'
]);

export async function createCommunityInSupabase(comm: Community): Promise<void> {
  const current = loadStoredCommunities();
  const updated = [comm, ...current.filter((c) => c.id !== comm.id)];
  saveStoredCommunities(updated);

  const payload: Record<string, any> = {};
  for (const [key, val] of Object.entries(comm)) {
    if (ALLOWED_COMMUNITY_COLUMNS.has(key)) {
      payload[key] = val;
    }
  }

  const client = getSupabaseClient();
  const config = getSupabaseConfig();

  if (client) {
    try {
      const { error } = await client.from('communities').upsert(payload);
      if (error) console.warn('Supabase community create error:', error.message || error);
    } catch (err) {
      console.warn('Supabase community create exception:', err);
    }
  }

  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      fetch(`${cleanUrl}/rest/v1/communities`, {
        method: 'POST',
        headers: await supabaseRestHeaders({
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        }),
        body: JSON.stringify(payload)
      }).catch(() => {});
    } catch {}
  }
}

export async function updateCommunityInSupabase(commId: string, updateData: Partial<Community>): Promise<void> {
  const current = loadStoredCommunities();
  const updated = current.map((c) => (c.id === commId ? { ...c, ...updateData } : c));
  saveStoredCommunities(updated);

  const payload: Record<string, any> = {
    updated_at: new Date().toISOString()
  };
  for (const [key, val] of Object.entries(updateData)) {
    if (ALLOWED_COMMUNITY_COLUMNS.has(key)) {
      if (key === 'members_count') {
        payload[key] = Math.max(0, parseInt(String(val), 10) || 0);
      } else {
        payload[key] = val;
      }
    }
  }

  const client = getSupabaseClient();
  const config = getSupabaseConfig();

  if (client) {
    try {
      const { error } = await client.from('communities').update(payload).eq('id', commId);
      if (error) console.warn('Supabase community update error:', error.message || error);
    } catch (err) {
      console.warn('Supabase community update exception:', err);
    }
  }

  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      fetch(`${cleanUrl}/rest/v1/communities?id=eq.${encodeURIComponent(commId)}`, {
        method: 'PATCH',
        headers: await supabaseRestHeaders({
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        }),
        body: JSON.stringify(payload)
      }).catch(() => {});
    } catch {}
  }
}

export async function deleteCommunityFromSupabase(commId: string): Promise<void> {
  const current = loadStoredCommunities();
  const updated = current.filter((c) => c.id !== commId);
  saveStoredCommunities(updated);

  const client = getSupabaseClient();
  const config = getSupabaseConfig();

  if (client) {
    try {
      const { error } = await client.from('communities').delete().eq('id', commId);
      if (error) console.warn('Supabase community delete error:', error.message || error);
    } catch (err) {
      console.warn('Supabase community delete exception:', err);
    }
  }

  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      fetch(`${cleanUrl}/rest/v1/communities?id=eq.${encodeURIComponent(commId)}`, {
        method: 'DELETE',
        headers: await supabaseRestHeaders({ Prefer: 'return=minimal' })
      }).catch(() => {});
    } catch {}
  }
}

// -------------------------------------------------------------
// JOB & TEAM LISTINGS (SUPABASE POSTGRESQL)
// -------------------------------------------------------------

export const INITIAL_JOB_LISTINGS: JobListing[] = [];

export function loadStoredJobListings(): JobListing[] {
  const data = localStorage.getItem(STORAGE_KEYS.JOB_LISTINGS);
  if (data) {
    try {
      const parsed: JobListing[] = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed.filter((j) => j && j.id);
    } catch {
      // Fallback
    }
  }
  return [];
}

export function saveStoredJobListings(listings: JobListing[]): void {
  const clean = (listings || []).filter((j) => j && j.id);
  localStorage.setItem(STORAGE_KEYS.JOB_LISTINGS, JSON.stringify(clean));
}

export async function fetchJobListingsFromSupabase(): Promise<JobListing[]> {
  const client = getSupabaseClient();
  const localListings = loadStoredJobListings();
  const listingsMap = new Map<string, JobListing>();
  const deletedJobs = loadDeletedJobIds();

  if (client) {
    try {
      const { data, error } = await client
        .from('job_listings')
        .select(PUBLIC_JOB_LISTING_COLUMNS)
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        data.forEach((item: any) => {
          if (item && item.id && !deletedJobs.includes(item.id)) {
            let parsedAuthor: any = {
              username: item.author_username || item.username || 'anonim',
              display_name: item.author_name || item.display_name || item.author_username || 'Geliştirici',
              avatar_url: item.author_avatar || item.avatar_url || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
              role: item.author_role || item.role || 'Geliştirici'
            };

            if (typeof item.author === 'string') {
              try {
                const json = JSON.parse(item.author);
                if (json && typeof json === 'object') parsedAuthor = { ...parsedAuthor, ...json };
              } catch {}
            } else if (item.author && typeof item.author === 'object') {
              parsedAuthor = { ...parsedAuthor, ...item.author };
            }

            /*
             * `applications` bu sorguda HİÇ GELMİYOR: sütun, anon ve authenticated
             * rollerinden sütun düzeyinde yetkiyle saklanıyor (başvuru gövdeleri
             * başvuranın adını, yaşını ve özgeçmişini taşıyor, ilan satırı ise herkese
             * açık). Dizi aşağıda `job_applications` tablosundan dolduruluyor; oradaki
             * politika onu yalnızca başvurana, ilan sahibine ve yöneticiye gösteriyor.
             *
             * Eski kurulumdan kalmış bir satır sütunu yine döndürürse diye ayrıştırma
             * duruyor, ama normal akışta boş kalıyor.
             */
            let parsedApps: any[] = [];
            if (Array.isArray(item.applications)) {
              parsedApps = item.applications;
            } else if (typeof item.applications === 'string') {
              try {
                const json = JSON.parse(item.applications);
                if (Array.isArray(json)) parsedApps = json;
              } catch {}
            }

            let parsedAppliedBy: string[] = [];
            if (Array.isArray(item.applied_by)) {
              parsedAppliedBy = item.applied_by;
            } else if (typeof item.applied_by === 'string') {
              try {
                const json = JSON.parse(item.applied_by);
                if (Array.isArray(json)) parsedAppliedBy = json;
              } catch {}
            }

            listingsMap.set(item.id, {
              id: item.id,
              type: item.type || 'job',
              title: item.title || 'İlan',
              description: item.description || '',
              quota: Number(item.quota) || 1,
              author: parsedAuthor,
              status: item.status || 'active',
              applications: parsedApps,
              applied_by: parsedAppliedBy,
              /*
               * Sayaç SATIRDAN okunuyor, dizinin uzunluğundan değil: dizi artık
               * yalnızca görmeye yetkili olan için doluyor, oysa "kaç başvuru var"
               * bilgisi herkese açık. Uzunluktan türetmek, başvuruları göremeyen
               * herkese 0 gösterirdi. `applications_count` sütunu okunabilir ve
               * tetikleyici onu yükten değil dizideki değişimden türetiyor.
               */
              applications_count: Number.isFinite(Number(item.applications_count))
                ? Number(item.applications_count)
                : parsedApps.length,
              created_at: item.created_at || new Date().toISOString(),
              time_ago: 'Az önce'
            });
          }
        });
      }

      // Also merge incoming records from job_applications table to guarantee all applicant submissions are present
      try {
        const { data: appsData } = await client
          .from('job_applications')
          .select('*')
          .order('created_at', { ascending: false });

        if (Array.isArray(appsData) && appsData.length > 0) {
          appsData.forEach((appItem: any) => {
            if (appItem && appItem.job_id && listingsMap.has(appItem.job_id)) {
              const target = listingsMap.get(appItem.job_id)!;
              const existingApps = target.applications || [];
              const alreadyExists = existingApps.some(
                (a) => a.id === appItem.id || (a.applicant_username === appItem.applicant_username && a.job_id === appItem.job_id)
              );
              if (!alreadyExists) {
                const formattedApp: JobApplication = {
                  id: appItem.id,
                  job_id: appItem.job_id,
                  job_title: target.title || appItem.job_title || 'İlan',
                  applicant_user_id: appItem.applicant_id || `usr_${appItem.applicant_username}`,
                  applicant_username: appItem.applicant_username,
                  /*
                   * Görünen ad artık ÖNCE profilden gelen `applicant_display_name`.
                   * Eskiden doğrudan `appItem.name` okunuyordu — o, başvuru formundaki
                   * "Ad" alanı; profil adıyla aynı olmak zorunda değil ve o sütun hiç
                   * yazılmadığı için liste her zaman form adını gösteriyordu.
                   */
                  applicant_display_name:
                    appItem.applicant_display_name || appItem.name || appItem.applicant_username,
                  /* Avatar sütunu okunuyor: önceden hiç taşınmıyordu, bu yüzden
                     başvuranlar penceresinde herkes aynı stok fotoğrafla görünüyordu. */
                  applicant_avatar: appItem.applicant_avatar,
                  name: appItem.name,
                  age: Number(appItem.age) || 20,
                  experience: appItem.experience || '',
                  languages: appItem.languages || '',
                  description: appItem.description || '',
                  status: appItem.status || 'pending',
                  created_at: appItem.created_at || new Date().toISOString()
                };
                existingApps.push(formattedApp);
                target.applications = existingApps;
                /*
                 * Sayaç yalnızca YUKARI doğru düzeltiliyor.
                 *
                 * `job_applications` RLS ile süzülüyor: başvuran yalnızca kendi
                 * kaydını görüyor. Sayacı burada dizinin uzunluğuna EŞİTLEMEK,
                 * 12 başvurulu bir ilanda başvuranın ekranında "1" yazdırırdı.
                 * Satırdan okunan gerçek sayı daha büyükse o korunuyor.
                 */
                target.applications_count = Math.max(
                  Number(target.applications_count) || 0,
                  existingApps.length
                );
                /* Karşılaştırma küçük harfe indirildi: liste "Nylithra", oturum
                   "nylithra" olduğunda aynı kişi iki kez ekleniyordu. */
                const applicantLower = (appItem.applicant_username || '').toLowerCase();
                const appliedLower = (target.applied_by || []).map((u) => (u || '').toLowerCase());
                if (applicantLower && !appliedLower.includes(applicantLower)) {
                  target.applied_by = [...(target.applied_by || []), applicantLower];
                }
              }
            }
          });
        }
      } catch (appErr) {
        console.warn('Fallback merging job_applications table:', appErr);
      }
    } catch (e) {
      console.warn('Error fetching job listings from Supabase:', e);
    }
  }

  // Preserve any very recent local listings (< 10 mins) not yet fetched
  const now = Date.now();
  localListings.forEach((lj) => {
    if (lj && lj.id && !listingsMap.has(lj.id) && !deletedJobs.includes(lj.id)) {
      const jobTime = new Date(lj.created_at || '').getTime();
      if (!isNaN(jobTime) && now - jobTime < 10 * 60 * 1000) {
        listingsMap.set(lj.id, lj);
      }
    }
  });

  const merged = Array.from(listingsMap.values()).sort(
    (a, b) => new Date(b.created_at || '').getTime() - new Date(a.created_at || '').getTime()
  );

  saveStoredJobListings(merged);
  return merged;
}

export function subscribeToJobListings(onUpdate: (listings: JobListing[]) => void): () => void {
  const client = getSupabaseClient();

  const refreshAndNotify = async () => {
    const list = await fetchJobListingsFromSupabase();
    onUpdate(list);
  };

  // 1. Initial local load
  onUpdate(loadStoredJobListings());

  // 2. Fetch from Supabase
  refreshAndNotify();

  // 3. Window event listener
  const handleLocalBroadcast = (e: any) => {
    if (e.detail?.listing) {
      const item = e.detail.listing as JobListing;
      const current = loadStoredJobListings();
      const updated = [item, ...current.filter((j) => j.id !== item.id)];
      saveStoredJobListings(updated);
      onUpdate(updated);
    } else if (e.detail?.deletedId) {
      const current = loadStoredJobListings().filter((j) => j.id !== e.detail.deletedId);
      saveStoredJobListings(current);
      onUpdate(current);
    }
  };
  window.addEventListener('c4e_job_broadcast', handleLocalBroadcast);

  // 4. Storage event listener (multi-tab)
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEYS.JOB_LISTINGS) {
      onUpdate(loadStoredJobListings());
    }
  };
  window.addEventListener('storage', handleStorage);

  if (!client) {
    return () => {
      window.removeEventListener('c4e_job_broadcast', handleLocalBroadcast);
      window.removeEventListener('storage', handleStorage);
    };
  }

  // 5. Supabase Realtime Channel
  const channel = client
    .channel('public:job_listings')
    .on('broadcast', { event: 'new_job' }, ({ payload }) => {
      if (payload?.id) {
        const item = payload as JobListing;
        const current = loadStoredJobListings();
        const updated = [item, ...current.filter((j) => j.id !== item.id)];
        saveStoredJobListings(updated);
        onUpdate(updated);
      }
    })
    .on('broadcast', { event: 'update_job' }, ({ payload }) => {
      if (payload?.id) {
        const item = payload as JobListing;
        const current = loadStoredJobListings();
        const updated = current.map((j) => (j.id === item.id ? item : j));
        saveStoredJobListings(updated);
        onUpdate(updated);
      }
    })
    .on('broadcast', { event: 'delete_job' }, ({ payload }) => {
      if (payload?.id) {
        const current = loadStoredJobListings().filter((j) => j.id !== payload.id);
        saveStoredJobListings(current);
        onUpdate(current);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'job_listings' }, async (payload: any) => {
      try {
        if (payload?.eventType === 'DELETE') {
          const deletedId = payload.old?.id;
          if (deletedId) {
            const current = loadStoredJobListings().filter((j) => j.id !== deletedId);
            saveStoredJobListings(current);
            onUpdate(current);
            return;
          }
        }
        refreshAndNotify();
      } catch (e) {
        console.warn('Realtime job refresh error:', e);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'job_applications' }, async () => {
      try {
        refreshAndNotify();
      } catch (e) {
        console.warn('Realtime job applications refresh error:', e);
      }
    })
    .subscribe();

  // 6. Active polling interval
  const pollInterval = setInterval(() => {
    refreshAndNotify();
  }, 4000);

  return () => {
    clearInterval(pollInterval);
    window.removeEventListener('c4e_job_broadcast', handleLocalBroadcast);
    window.removeEventListener('storage', handleStorage);
    client.removeChannel(channel);
  };
}

/**
 * Oturumdaki kullanıcının Supabase `auth.uid()` değeri; oturum yoksa null.
 *
 * `job_listings.author_id` gibi sahiplik sütunları bunu bekliyor. Satır politikaları önce
 * `author_id::text = auth.uid()::text` koşuluna bakıyor: alan boşsa her kontrol kullanıcı
 * adı yedeğine düşüyor, o da kullanıcı adı değiştiğinde sahipliği kaybettiriyor.
 */
export async function getCurrentAuthUserId(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    return data.session?.user?.id || null;
  } catch {
    return null;
  }
}

export async function createJobListing(listing: JobListing): Promise<void> {
  const current = loadStoredJobListings();
  const updated = [listing, ...current.filter((j) => j.id !== listing.id)];
  saveStoredJobListings(updated);

  try {
    window.dispatchEvent(new CustomEvent('c4e_job_broadcast', { detail: { listing } }));
  } catch {}

  const client = getSupabaseClient();
  if (client) {
    try {
      client.channel('public:job_listings').send({
        type: 'broadcast',
        event: 'new_job',
        payload: listing
      });
    } catch {}
  }

  /*
   * İLAN YÜKÜ — OLMAYAN SÜTUNLAR KALDIRILDI.
   *
   * Burada `author_username`, `author_name` ve `author_avatar` gönderiliyordu. BU ÜÇ SÜTUN
   * `public.job_listings` TABLOSUNDA YOK: yazar bilgisi tek bir `author JSONB` sütununda
   * duruyor. PostgREST her biri için ayrı ayrı PGRST204 ("Could not find the ... column")
   * döndürüyordu ve `resilientSupabaseUpsert` sütunu atıp yeniden deniyordu — yani her ilan
   * oluşturma DÖRT istek harcıyor ve `maxRetries` sınırına (4) tam dayanıyordu. Hatalardan
   * biri farklı sırada gelse ya da dördüncü denemede başka bir sorun çıksa ilan hiç
   * kaydedilmiyor, kullanıcıya da yalnızca konsola düşen bir uyarı kalıyordu: ilan
   * ekranda görünüyor ama yenilemede kayboluyordu.
   *
   * `author_id` ise tam tersi: sütun VAR ama hiç yazılmıyordu. Silme politikası önce
   * `author_id = auth.uid()` koşuluna bakıyor; alan boş olduğu için her silme kullanıcı
   * adı yedeğine düşüyordu. Artık doğru değerle yazılıyor.
   */
  const payload: Record<string, any> = {
    id: listing.id,
    type: listing.type,
    title: sanitizeText(listing.title),
    description: sanitizeText(listing.description),
    quota: listing.quota,
    author: listing.author,
    author_id: (await getCurrentAuthUserId()) || null,
    status: listing.status || 'active',
    created_at: listing.created_at || new Date().toISOString(),
    applications: listing.applications || [],
    applied_by: listing.applied_by || []
  };

  const result = await resilientSupabaseUpsert('job_listings', payload);
  if (!result.success && result.error) {
    console.warn('Supabase job listing sync error:', result.error);
  }
}

export async function deleteJobListing(jobId: string): Promise<void> {
  if (!jobId) return;

  // 1. Mark as permanently deleted in local blacklist & answered apps
  saveDeletedJobId(jobId);
  markJobApplicationAsAnswered(jobId);

  // 2. Remove from local job listings cache
  const current = loadStoredJobListings();
  const updated = current.filter((j) => j.id !== jobId);
  saveStoredJobListings(updated);

  // 3. Purge all related job application notifications locally
  const currentNotifs = loadStoredNotifications();
  const filteredNotifs = currentNotifs.filter(
    (n) => !(n.type === 'job_application' && (n.target_id === jobId || isJobListingDeleted(n.target_id)))
  );
  saveStoredNotifications(filteredNotifs);

  try {
    window.dispatchEvent(new CustomEvent('c4e_job_broadcast', { detail: { deletedId: jobId } }));
    window.dispatchEvent(new CustomEvent('c4e_notification_update', { detail: { filteredNotifs } }));
  } catch {}

  const client = getSupabaseClient();
  const config = getSupabaseConfig();

  if (client) {
    try {
      client.channel('public:job_listings').send({
        type: 'broadcast',
        event: 'delete_job',
        payload: { id: jobId }
      });
      // Delete listing from job_listings
      await client.from('job_listings').delete().eq('id', jobId);
      // Delete all related applications from job_applications
      await client.from('job_applications').delete().eq('job_id', jobId);
      // Delete all related notifications from notifications table
      await client.from('notifications').delete().match({ type: 'job_application', target_id: jobId });
      await client.from('notifications').delete().eq('target_id', jobId);
      await client.from('notifications').delete().ilike('id', `notif_job_app_${jobId}_%`);
    } catch (err) {
      console.warn('Supabase job listing delete error:', err);
    }
  }

  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      fetch(`${cleanUrl}/rest/v1/job_listings?id=eq.${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: await supabaseRestHeaders({ Prefer: 'return=minimal' })
      }).catch(() => {});
      fetch(`${cleanUrl}/rest/v1/job_applications?job_id=eq.${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: await supabaseRestHeaders({ Prefer: 'return=minimal' })
      }).catch(() => {});
      fetch(`${cleanUrl}/rest/v1/notifications?type=eq.job_application&target_id=eq.${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: await supabaseRestHeaders({ Prefer: 'return=minimal' })
      }).catch(() => {});
    } catch {}
  }
}

export async function submitJobApplication(
  application: JobApplication,
  onNotifyAuthor?: (notification: NotificationItem) => void
): Promise<boolean> {
  const cleanApplicant = (application.applicant_username || '').toLowerCase().trim();
  const jobId = application.job_id;

  // 1. Guard against applying to deleted jobs
  if (!jobId || isJobListingDeleted(jobId)) {
    console.warn('Job listing has been deleted. Application aborted.');
    return false;
  }

  const currentListings = loadStoredJobListings();
  let targetJob = currentListings.find((j) => j.id === jobId);

  const client = getSupabaseClient();

  if (!targetJob && client) {
    try {
      const { data } = await client
        .from('job_listings')
        .select(PUBLIC_JOB_LISTING_COLUMNS)
        .eq('id', jobId)
        .maybeSingle();
      if (data) {
        // Sütun listesi değişken olduğu için istemci satır tipini çıkaramıyor;
        // `applications` alanı burada hiç okunmuyor (sütun yetkisi onu saklıyor).
        targetJob = data as unknown as JobListing;
      }
    } catch {}
  }

  // If job listing is not found or has been removed, do not proceed with fake listing
  if (!targetJob) {
    console.warn('Target job listing not found or removed.');
    return false;
  }

  // 2. Prevent duplicate applications from the same user to the same listing
  const alreadyApplied =
    (targetJob.applied_by || []).some((u) => (u || '').toLowerCase() === cleanApplicant) ||
    (targetJob.applications || []).some((a) => (a.applicant_username || '').toLowerCase() === cleanApplicant);

  if (alreadyApplied) {
    console.info('Applicant has already submitted an application for this listing.');
    return true; // Gracefully acknowledge without re-firing notifications
  }

  // 3. Ensure this application alerts the author AT MOST ONCE
  if (hasJobApplicationBeenAlerted(jobId, cleanApplicant)) {
    console.info('Application notification already alerted once.');
    return true;
  }
  markJobApplicationAsAlerted(jobId, cleanApplicant);

  const cleanApp: JobApplication = {
    ...application,
    /*
     * KİMLİK HER ZAMAN BELİRLENİMCİ.
     *
     * Burada `application.id || ...` yazıyordu ve arayüz her zaman rastgele bir kimlik
     * ("app_<zaman>_<rastgele>") gönderdiği için yedek değer HİÇ kullanılmıyordu. Sonuç:
     * aynı kişi aynı ilana iki kez başvurduğunda veritabanında iki AYRI satır doğuyordu
     * — birincil anahtar çakışmadığı için veritabanı da engelleyemiyordu. Tek koruma
     * istemcinin yerel listesiydi; o liste temizlenince (başka cihaz, gizli pencere)
     * koruma da yok oluyordu.
     *
     * `app_<ilan>_<kullanıcı>` biçimiyle ikinci başvuru 23505 ile reddediliyor: tekillik
     * artık arayüzün hafızasında değil, veritabanının kendisinde.
     */
    id: `app_${jobId}_${cleanApplicant}`,
    name: sanitizeText(application.name),
    experience: sanitizeText(application.experience),
    languages: sanitizeText(application.languages),
    description: sanitizeText(application.description)
  };

  const updatedApps = [...(targetJob.applications || []), cleanApp];
  /*
   * `applied_by` SADECE kullanıcı adı taşır.
   *
   * Eskiden listeye hem `applicant_user_id` hem `applicant_username` giriyordu. İki sorun:
   *  1. `applicant_user_id` tanımsız olabiliyor ve diziye `undefined` sızıyordu (JSON'da
   *     `null`), sonra "başvurdu mu?" kontrolleri bu boş girdiye takılıyordu.
   *  2. Veritabanı tetikleyicisi (`apply_own_membership`) listeden yalnızca ÇAĞIRANIN
   *     kullanıcı adını kabul ediyor; kullanıcı kimliği zaten eleniyordu. Yani istemcinin
   *     yerel kopyası ile sunucudaki satır birbirini tutmuyordu.
   *
   * Karşılaştırmalar her yerde küçük harfle yapıldığı için giren değer de küçük harf.
   */
  const appliedBy = Array.from(
    new Set(
      [...(targetJob.applied_by || []), application.applicant_username]
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        .map((u) => u.toLowerCase().trim())
    )
  );

  const updatedJob: JobListing = {
    ...targetJob,
    applications: updatedApps,
    applications_count: updatedApps.length,
    applied_by: appliedBy
  };

  const updatedListings = currentListings.map((j) => (j.id === targetJob.id ? updatedJob : j));
  if (!currentListings.some((j) => j.id === targetJob.id)) {
    updatedListings.unshift(updatedJob);
  }
  saveStoredJobListings(updatedListings);

  try {
    window.dispatchEvent(new CustomEvent('c4e_job_broadcast', { detail: { listing: updatedJob } }));
  } catch {}

  // Deterministic Notification ID prevents duplicate rows and repeated alerts
  const notifId = `notif_job_app_${targetJob.id}_${cleanApplicant}`;
  markNotificationAsAlerted(notifId);

  const notification: NotificationItem = {
    id: notifId,
    type: 'job_application',
    recipient_id: targetJob.author.username,
    actor: {
      username: application.applicant_username,
      display_name: application.applicant_display_name || application.name || application.applicant_username,
      avatar_url: application.applicant_avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150'
    },
    content: `"${targetJob.title}" başlıklı ${targetJob.type === 'team' ? 'ekip' : 'iş'} ilanınıza başvurdu.`,
    time_ago: 'Az önce',
    is_read: false,
    target_id: targetJob.id,
    created_at: new Date().toISOString()
  };

  /*
   * KENDİ İLANINA BAŞVURAN KENDİNE BİLDİRİM ALMAZ.
   *
   * Bu blok "oturumdaki kişi ilan sahibiyse bildir" diyordu. İlan sahibi KENDİ ilanına
   * başvurduğunda bu koşul da tutuyor ve kişi "ilanınıza başvuruldu" bildirimini kendi
   * eylemi için alıyordu. Başvuran ile sahip aynı kişiyse bildirim doğmuyor.
   */
  const selfApplication = cleanApplicant === (targetJob.author?.username || '').toLowerCase().trim();

  try {
    const localUser = loadStoredProfile();
    if (
      !selfApplication &&
      localUser &&
      targetJob.author.username &&
      localUser.username.toLowerCase() === targetJob.author.username.toLowerCase() &&
      onNotifyAuthor
    ) {
      onNotifyAuthor(notification);
    }
  } catch {}

  // Send real-time and database persistent notification to job author
  await sendNotificationService(notification);

  // Send an automatic DM to the job author once
  try {
    const authorUser = (targetJob.author?.username || '').toLowerCase();
    const applicantUser = cleanApplicant;
    if (authorUser && applicantUser && authorUser !== applicantUser) {
      const sorted = [applicantUser, authorUser].sort();
      const convId = `dm_${sorted.join('_')}`;
      const introText = `💼 Merhaba! "${targetJob.title}" başlıklı ${targetJob.type === 'team' ? 'ekip' : 'iş'} ilanınıza başvuru yaptım.\n\n👤 Başvuran: ${cleanApp.name}\n🎂 Yaş: ${cleanApp.age}\n💼 Deneyim: ${cleanApp.experience}\n🛠️ Diller/Teknolojiler: ${cleanApp.languages}\n📝 Açıklama: ${cleanApp.description}`;
      const { encrypted, durationMs } = await encryptE2EEMessage(introText, convId);
      const directMsg: ChatMessage = {
        id: `msg_app_${targetJob.id}_${applicantUser}`,
        conversation_id: convId,
        is_group: false,
        sender_id: application.applicant_user_id || `usr_${applicantUser}`,
        sender_username: application.applicant_username,
        sender_display_name: application.applicant_display_name || application.name || application.applicant_username,
        sender_avatar: application.applicant_avatar,
        content: encrypted,
        decrypted_text: introText,
        status: 'delivered',
        created_at: new Date().toISOString(),
        encryption_duration_ms: durationMs
      };
      await sendMessageService(directMsg);
    }
  } catch (dmErr) {
    console.warn('Auto job application DM error:', dmErr);
  }

  // Also push to local stored notifications if target author matches local user
  try {
    const localUser = loadStoredProfile();
    if (!selfApplication && localUser && targetJob.author.username && localUser.username.toLowerCase() === targetJob.author.username.toLowerCase()) {
      const storedNotifs = loadStoredNotifications();
      if (!storedNotifs.some((n) => n.id === notification.id)) {
        saveStoredNotifications([notification, ...storedNotifs]);
      }
    }
  } catch {}

  // Dispatch Webhooks (Discord, Jubbio, Telegram) configured in settings
  try {
    sendJobApplicationWebhook(targetJob, cleanApp).catch((err) => {
      console.warn('Webhook dispatch error:', err);
    });
  } catch (err) {
    console.warn('Webhook execution error:', err);
  }

  if (client) {
    try {
      /*
       * EKSİK ALANLAR EKLENDİ.
       *
       * `applicant_display_name`, `applicant_avatar`, `job_title` ve `status` sütunları
       * tabloda VAR ama buraya hiç yazılmıyordu. Sonucu ilan sahibi görüyordu: başvuru
       * listesinde herkesin avatarı aynı stok fotoğraftı ve görünen ad yerine form
       * alanındaki "ad" yazıyordu, çünkü okunacak veri hiç kaydedilmemişti.
       *
       * Hata da yutuluyordu: supabase-js fırlatmaz, `{ error }` döndürür — alttaki
       * try/catch bu yüzden hiçbir zaman devreye girmiyordu. 23505 (aynı başvuru zaten
       * var) beklenen durum, gerisi gerçekten yazılması gereken bir uyarı.
       */
      const { error: appInsertErr } = await client.from('job_applications').insert({
        id: cleanApp.id,
        job_id: cleanApp.job_id,
        job_title: targetJob.title || cleanApp.job_title,
        applicant_id: cleanApp.applicant_user_id,
        applicant_username: cleanApp.applicant_username,
        applicant_display_name: cleanApp.applicant_display_name || cleanApp.name,
        applicant_avatar: cleanApp.applicant_avatar,
        name: cleanApp.name,
        age: cleanApp.age,
        experience: cleanApp.experience,
        languages: cleanApp.languages,
        description: cleanApp.description,
        status: cleanApp.status || 'pending',
        created_at: cleanApp.created_at
      });
      if (appInsertErr && appInsertErr.code !== '23505') {
        console.warn('Başvuru satırı yazılamadı:', appInsertErr.message);
      }

      /*
       * SAYAÇ DA YAZILIYOR — "kaç kişi başvurdu" bu yüzden görünmüyordu.
       *
       * Bu güncelleme yalnızca `applications` ve `applied_by` yazıyordu.
       * `applications_count` sütununa hiç dokunulmadığı için satırda 0 kalıyordu.
       * Başvuru gövdeleri (`applications`) ise anon/authenticated rollerinden sütun
       * düzeyinde yetkiyle saklı; ilan listesi onu HİÇ okuyamıyor, sayıyı yalnızca
       * `applications_count` üzerinden öğrenebiliyor. Sonuç: başvuru yapılmış bir
       * ilanda herkese "0 başvuru" yazıyordu.
       *
       * Sahibi olmayan biri yazdığında `restrict_job_listing_updates` tetikleyicisi
       * sayacı yine kendi hesabıyla değiştiriyor, yani buradaki değer güvenlik açığı
       * değil: tetikleyici varsa onunki geçerli, yoksa (şema henüz uygulanmadıysa)
       * doğru sayı yine de satıra düşüyor.
       */
      const countPayload = {
        applications: updatedApps,
        applied_by: appliedBy,
        applications_count: updatedApps.length
      };

      const { error: updateErr } = await client
        .from('job_listings')
        .update(countPayload)
        .eq('id', targetJob.id);

      if (updateErr) {
        await resilientSupabaseUpsert('job_listings', {
          id: targetJob.id,
          ...countPayload
        });
      }

      // Broadcast update to real-time channel
      const jobChan = client.channel('public:job_listings');
      jobChan.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          jobChan.send({
            type: 'broadcast',
            event: 'update_job',
            payload: updatedJob
          }).finally(() => client.removeChannel(jobChan));
        }
      });
    } catch (err) {
      console.warn('Supabase application sync error:', err);
    }
  }

  return true;
}

// -------------------------------------------------------------
// NOTIFICATIONS PERSISTENCE & REAL-TIME
// -------------------------------------------------------------

export function loadStoredNotifications(): NotificationItem[] {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        // Automatically purge any stale notifications for deleted job listings
        const filtered = parsed.filter(
          (n) => !(n && n.type === 'job_application' && isJobListingDeleted(n.target_id))
        );
        if (filtered.length !== parsed.length) {
          saveStoredNotifications(filtered);
        }
        return filtered;
      }
    }
  } catch {}
  return [];
}

export function saveStoredNotifications(notifications: NotificationItem[]): void {
  try {
    const clean = (notifications || []).filter(
      (n) => !(n && n.type === 'job_application' && isJobListingDeleted(n.target_id))
    );
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(clean));
  } catch {}
}

export async function markNotificationAsReadInSupabase(notifId: string): Promise<void> {
  if (!notifId) return;
  const current = loadStoredNotifications();
  let targetJobId: string | undefined;
  let applicantUser: string | undefined;

  const updated = current.map((n) => {
    if (n.id === notifId) {
      if (n.type === 'job_application') {
        targetJobId = n.target_id;
        applicantUser = n.actor?.username;
      }
      return { ...n, is_read: true };
    }
    return n;
  });

  saveStoredNotifications(updated);
  if (targetJobId) {
    markJobApplicationAsAnswered(targetJobId, applicantUser);
  }

  try {
    window.dispatchEvent(new CustomEvent('c4e_notification_update', { detail: { filteredNotifs: updated } }));
  } catch {}

  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('notifications').update({ is_read: true }).eq('id', notifId);
    } catch (err) {
      console.warn('Supabase markNotificationAsRead error:', err);
    }
  }
}

export async function markAllNotificationsAsReadInSupabase(username: string): Promise<void> {
  const cleanUser = (username || '').toLowerCase().trim();
  const current = loadStoredNotifications();
  current.forEach((n) => {
    if (n.type === 'job_application' && n.target_id) {
      markJobApplicationAsAnswered(n.target_id, n.actor?.username);
    }
  });
  const updated = current.map((n) => ({ ...n, is_read: true }));
  saveStoredNotifications(updated);

  try {
    window.dispatchEvent(new CustomEvent('c4e_notification_update', { detail: { filteredNotifs: updated } }));
  } catch {}

  const client = getSupabaseClient();
  if (client && cleanUser) {
    try {
      await client.from('notifications').update({ is_read: true }).ilike('recipient_id', cleanUser);
    } catch (err) {
      console.warn('Supabase markAllNotificationsAsRead error:', err);
    }
  }
}

export async function markJobApplicationAsAnsweredOrRead(jobId?: string, applicantUsername?: string): Promise<void> {
  if (!jobId) return;
  markJobApplicationAsAnswered(jobId, applicantUsername);

  const current = loadStoredNotifications();
  const cleanApplicant = (applicantUsername || '').toLowerCase().trim();
  let hasChange = false;

  const updated = current.map((n) => {
    if (n.type === 'job_application' && n.target_id === jobId) {
      if (!cleanApplicant || (n.actor?.username || '').toLowerCase().trim() === cleanApplicant) {
        hasChange = true;
        return { ...n, is_read: true };
      }
    }
    return n;
  });

  if (hasChange) {
    saveStoredNotifications(updated);
    try {
      window.dispatchEvent(new CustomEvent('c4e_notification_update', { detail: { filteredNotifs: updated } }));
    } catch {}
  }

  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('notifications').update({ is_read: true }).eq('type', 'job_application').eq('target_id', jobId);
    } catch (err) {
      console.warn('Supabase markJobApplicationAsAnsweredOrRead error:', err);
    }
  }
}

export async function markNotificationsFromUserAsRead(actorUsername: string): Promise<void> {
  const cleanActor = (actorUsername || '').toLowerCase().trim();
  if (!cleanActor) return;

  const current = loadStoredNotifications();
  let hasChange = false;

  const updated = current.map((n) => {
    const notifActor = (n.actor?.username || '').toLowerCase().trim();
    if (notifActor === cleanActor && !n.is_read) {
      hasChange = true;
      if (n.type === 'job_application' && n.target_id) {
        markJobApplicationAsAnswered(n.target_id, notifActor);
      }
      return { ...n, is_read: true };
    }
    return n;
  });

  if (hasChange) {
    saveStoredNotifications(updated);
    try {
      window.dispatchEvent(new CustomEvent('c4e_notification_update', { detail: { filteredNotifs: updated } }));
    } catch {}
  }

  const client = getSupabaseClient();
  if (client) {
    try {
      await client
        .from('notifications')
        .update({ is_read: true })
        .filter('actor->>username', 'ilike', cleanActor);
    } catch {}
  }
}

export async function clearAllNotificationsInSupabase(username: string): Promise<void> {
  const cleanUser = (username || '').toLowerCase().trim();
  saveStoredNotifications([]);
  try {
    window.dispatchEvent(new CustomEvent('c4e_notification_update', { detail: { filteredNotifs: [] } }));
  } catch {}

  const client = getSupabaseClient();
  if (client && cleanUser) {
    try {
      await client.from('notifications').delete().ilike('recipient_id', cleanUser);
    } catch (err) {
      console.warn('Supabase clearAllNotifications error:', err);
    }
  }
}

export async function fetchNotificationsFromSupabase(currentUsername: string): Promise<NotificationItem[]> {
  const cleanUser = (currentUsername || '').toLowerCase().trim();
  const local = loadStoredNotifications();
  const client = getSupabaseClient();
  if (!client || !cleanUser) return local;

  try {
    const { data, error } = await client
      .from('notifications')
      .select('*')
      .ilike('recipient_id', cleanUser)
      .order('created_at', { ascending: false })
      .limit(60);

    if (!error && Array.isArray(data)) {
      const map = new Map<string, NotificationItem>();
      local.forEach((n) => {
        if (!(n.type === 'job_application' && isJobListingDeleted(n.target_id))) {
          map.set(n.id, n);
        }
      });

      data.forEach((item: any) => {
        // Automatically purge and delete notifications for deleted jobs from Supabase
        if (item.type === 'job_application' && isJobListingDeleted(item.target_id)) {
          if (client && item.id) {
            Promise.resolve(client.from('notifications').delete().eq('id', item.id)).catch(() => {});
          }
          return;
        }

        let actor = item.actor;
        if (typeof actor === 'string') {
          try {
            actor = JSON.parse(actor);
          } catch {}
        }

        // Check if locally marked as read or if this application has been answered
        const localItem = map.get(item.id);
        const answered = item.type === 'job_application' && item.target_id
          ? isJobApplicationAnsweredOrRead(item.target_id, actor?.username)
          : false;

        const isRead = Boolean(localItem ? (localItem.is_read || item.is_read || answered) : (item.is_read || answered));

        map.set(item.id, {
          id: item.id,
          recipient_id: item.recipient_id,
          type: item.type,
          actor: actor || { username: 'anonim', display_name: 'Biri' },
          content: item.content,
          is_read: isRead,
          target_id: item.target_id,
          created_at: item.created_at || new Date().toISOString(),
          time_ago: 'Az önce'
        });
      });
      const merged = Array.from(map.values()).sort(
        (a, b) => new Date(b.created_at || '').getTime() - new Date(a.created_at || '').getTime()
      );
      saveStoredNotifications(merged);
      return merged;
    }
  } catch (err) {
    console.warn('Supabase notifications fetch error:', err);
  }
  return local;
}

/**
 * Bir gönderi etkileşimi için gönderi sahibine bildirim gönderir.
 *
 * NEDEN VAR
 * ---------
 * Daha önce `sendNotificationService` TÜM uygulamada tek bir yerden çağrılıyordu: iş ilanı
 * başvurusu. Beğeni ve repost hiç bildirim üretmiyordu; yorum ise bildirim üretiyor ama
 * `recipient_id` ALANI OLMADAN üretiyordu. Alıcısı olmayan bildirim yalnızca yerel duruma
 * ekleniyordu — yani yoruma yanıt olarak bildirimi gönderi sahibi değil, YORUMU YAZAN
 * kişi alıyordu ("gönderinize yorum yaptı" yazısını kendi ekranında görüyordu). Bu işlev
 * o üç yolu da tek bir doğru yola bağlıyor.
 *
 * KİMLİK NEDEN BELİRLENİMCİ (deterministic)
 * -----------------------------------------
 * Beğeni geri alınıp yeniden verilebilir. Kimlik `Date.now()` olsaydı her beğenide yeni bir
 * satır ve yeni bir telefon bildirimi doğardı. `notif_like_<gönderi>_<kullanıcı>` biçimi
 * tekrar beğeniyi aynı satıra yazıyor (`upsert`, onConflict: id), yani en fazla bir kez
 * haber veriliyor. Yorumda kimliğe yorumun kendi kimliği giriyor: iki ayrı yorum iki ayrı
 * bildirimdir.
 *
 * `recipientUsername` kendi kullanıcı adınla aynıysa hiçbir şey yapılmaz: kendi gönderini
 * beğenmek bildirim üretmemeli.
 */
export async function notifyPostInteraction(params: {
  kind: 'like' | 'comment' | 'repost';
  postId: string;
  recipientUsername: string;
  actor: { username: string; display_name?: string; avatar_url?: string };
  /** Yorum için: aynı gönderiye atılan her yorumun ayrı bildirim olması gerekiyor. */
  dedupeKey?: string;
  content: string;
}): Promise<void> {
  const recipient = (params.recipientUsername || '').toLowerCase().trim();
  const actorName = (params.actor?.username || '').toLowerCase().trim();
  if (!recipient || !actorName) return;
  if (recipient === actorName) return;
  if (!params.postId) return;

  const suffix = params.dedupeKey ? `_${params.dedupeKey}` : '';
  const notification: NotificationItem = {
    id: `notif_${params.kind}_${params.postId}_${actorName}${suffix}`,
    type: params.kind,
    recipient_id: recipient,
    actor: {
      username: params.actor.username,
      display_name: params.actor.display_name || params.actor.username,
      avatar_url: params.actor.avatar_url
    },
    content: params.content,
    time_ago: 'Az önce',
    is_read: false,
    target_id: params.postId,
    created_at: new Date().toISOString()
  };

  await sendNotificationService(notification);
}

export async function sendNotificationService(notification: NotificationItem): Promise<void> {
  const recipient = (notification.recipient_id || '').toLowerCase().trim();
  if (!recipient) return;

  /*
   * KENDİ EYLEMİNE BİLDİRİM GİTMEZ.
   *
   * Bu kontrol `notifyPostInteraction` içinde vardı ama ORASI tek giriş değil: iş
   * başvurusu, proje takibi ve topluluk akışları `sendNotificationService`'i doğrudan
   * çağırıyor. Kendi ilanına başvuran ya da kendi gönderisini paylaşan birine "size
   * başvuruldu" düşüyordu. Kural artık tek ve son kapıda: alıcı ile eylemi yapan aynı
   * kişiyse bildirim hiç doğmuyor — ne yerel olay, ne yayın, ne satır.
   */
  const actor = (notification.actor?.username || '').toLowerCase().trim();
  if (actor && actor === recipient) return;

  // Abort if notification belongs to a deleted job listing
  if (notification.type === 'job_application' && isJobListingDeleted(notification.target_id)) {
    return;
  }

  // 1. Same-window local event
  try {
    window.dispatchEvent(new CustomEvent('c4e_notification_broadcast', { detail: notification }));
  } catch {}

  const client = getSupabaseClient();
  if (client) {
    // 2. Realtime Broadcast to recipient
    const chanName = `c4e_send_notify_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const notifyChan = client.channel(chanName);
    notifyChan.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        notifyChan.send({
          type: 'broadcast',
          event: 'new_notification',
          payload: notification
        }).finally(() => {
          client.removeChannel(notifyChan);
        });
      }
    });

    /*
     * 3. Kalıcı satır.
     *
     * DİKKAT: supabase-js veritabanı hatasında FIRLATMAZ, `{ error }` DÖNDÜRÜR. Buradaki
     * try/catch bu yüzden yıllardır hiçbir şey yakalamıyordu: RLS bir eklemeyi reddetse
     * bile kod sessizce başarılı sayıyordu. Hata artık dönüş değerinden okunuyor.
     *
     * `upsert` + onConflict: id, aynı etkileşimin (beğen → geri al → yeniden beğen)
     * ikinci kez satır açmasını engelliyor.
     */
    try {
      const { error } = await client.from('notifications').insert({
        id: notification.id,
        recipient_id: recipient,
        type: notification.type,
        actor: notification.actor,
        content: notification.content,
        is_read: Boolean(notification.is_read),
        target_id: notification.target_id || null,
        created_at: notification.created_at || new Date().toISOString()
      });
      /*
       * 23505 = yinelenen birincil anahtar. BEKLENEN bir durum, hata değil: kimlikler
       * belirlenimci, yani aynı etkileşim ikinci kez denendiğinde (beğeniyi geri alıp
       * yeniden vermek gibi) satır zaten vardır ve kimseye ikinci kez haber verilmemelidir.
       *
       * Burada bilerek `upsert` KULLANILMIYOR. Upsert çakışmada UPDATE'e düşer, oysa
       * `notifications` tablosunun UPDATE politikası yalnızca ALICIYA açık — bildirimi
       * yazan kişi alıcı olmadığı için çakışan her upsert politika hatasına dönerdi.
       * Düz `insert` + 23505'i yok saymak hem doğru hem sessiz.
       */
      if (error && error.code !== '23505') {
        console.warn('Supabase bildirim satırı yazılamadı:', error.message);
      }
    } catch (err) {
      console.warn('Supabase notification insert error:', err);
    }
  }
}

export function subscribeToUserNotifications(
  currentUsername: string,
  onUpdate: (notifications: NotificationItem[]) => void,
  onNewNotification?: (notif: NotificationItem) => void
): () => void {
  const cleanUser = (currentUsername || '').toLowerCase().trim();
  if (!cleanUser) return () => {};

  // Initial load
  onUpdate(loadStoredNotifications());
  fetchNotificationsFromSupabase(cleanUser).then((list) => {
    onUpdate(list);
  });

  const handleNewNotif = (notif: NotificationItem) => {
    if (!notif || !notif.id) return;

    // Discard any notification for a deleted job listing
    if (notif.type === 'job_application' && isJobListingDeleted(notif.target_id)) {
      return;
    }

    const isAnswered = notif.type === 'job_application' && notif.target_id
      ? isJobApplicationAnsweredOrRead(notif.target_id, notif.actor?.username)
      : false;

    if (isAnswered) {
      notif.is_read = true;
    }

    const current = loadStoredNotifications();
    const alreadyStored = current.some((n) => n.id === notif.id);
    const alreadyAlerted = hasNotificationBeenAlerted(notif.id) ||
      (notif.type === 'job_application' && notif.target_id && notif.actor?.username
        ? (hasJobApplicationBeenAlerted(notif.target_id, notif.actor.username) || isAnswered)
        : false);

    if (!alreadyStored) {
      const updated = [notif, ...current];
      saveStoredNotifications(updated);
      onUpdate(updated);
    } else {
      const updated = current.map((n) => (n.id === notif.id ? { ...n, is_read: n.is_read || notif.is_read } : n));
      saveStoredNotifications(updated);
      onUpdate(updated);
    }

    // STRICT ONE-TIME ALERT: Only trigger sound and native notification once per lifecycle, and never for read/answered
    if (!alreadyAlerted && !notif.is_read) {
      markNotificationAsAlerted(notif.id);
      if (notif.type === 'job_application' && notif.target_id && notif.actor?.username) {
        markJobApplicationAsAlerted(notif.target_id, notif.actor.username);
      }
      if (onNewNotification) onNewNotification(notif);
    }
  };

  const handleCustomEvent = (e: any) => {
    if (e.detail) {
      handleNewNotif(e.detail);
    }
  };
  window.addEventListener('c4e_notification_broadcast', handleCustomEvent);

  const handleNotificationUpdate = (e: any) => {
    if (e.detail?.filteredNotifs) {
      onUpdate(e.detail.filteredNotifs);
    }
  };
  window.addEventListener('c4e_notification_update', handleNotificationUpdate);

  const client = getSupabaseClient();
  let channel: any = null;
  if (client) {
    channel = client
      .channel(`c4e_notify_${cleanUser}`)
      .on('broadcast', { event: 'new_notification' }, ({ payload }) => {
        if (payload) handleNewNotif(payload as NotificationItem);
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_id=eq.${cleanUser}`
        },
        (payload) => {
          if (payload.new) {
            let actor = payload.new.actor;
            if (typeof actor === 'string') {
              try { actor = JSON.parse(actor); } catch {}
            }
            handleNewNotif({
              id: payload.new.id,
              recipient_id: payload.new.recipient_id,
              type: payload.new.type,
              actor: actor || { username: 'biri', display_name: 'Biri' },
              content: payload.new.content,
              is_read: Boolean(payload.new.is_read),
              target_id: payload.new.target_id,
              created_at: payload.new.created_at || new Date().toISOString(),
              time_ago: 'Az önce'
            });
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_id=eq.${cleanUser}`
        },
        (payload) => {
          if (payload.new) {
            const current = loadStoredNotifications();
            const updated = current.map((n) =>
              n.id === payload.new.id ? { ...n, is_read: Boolean(payload.new.is_read) } : n
            );
            saveStoredNotifications(updated);
            onUpdate(updated);
          }
        }
      )
      .subscribe();
  }

  return () => {
    window.removeEventListener('c4e_notification_broadcast', handleCustomEvent);
    window.removeEventListener('c4e_notification_update', handleNotificationUpdate);
    if (channel && client) {
      client.removeChannel(channel);
    }
  };
}

// -------------------------------------------------------------
// USER MANAGEMENT & PROFILES (ADMIN & REALTIME)
// -------------------------------------------------------------

export function loadStoredProfile(): UserProfile | null {
  const data = localStorage.getItem(STORAGE_KEYS.PROFILE);
  if (data) {
    try {
      return JSON.parse(data);
    } catch {
      return null;
    }
  }
  return null;
}

export function saveStoredProfile(profile: UserProfile): void {
  localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(profile));
}

/*
 * ÜYE ÖNBELLEĞİNİN SÜRÜMÜ.
 *
 * Eski bir hata, bir üyenin vitrinini BAŞKA üyelerin satırlarına yazıyordu
 * (bkz. SECURITY.md 2.7). Hata sunucu ve istemci tarafında kapatıldı, ama
 * tarayıcıda duran önbellek o bozuk satırları taşımaya devam ediyor: temiz bir
 * veritabanıyla bile ekranda yanlış vitrin görünüyor.
 *
 * Sürüm numarasını artırmak önbelleği bir kez geçersiz kılıyor; uygulama
 * listeyi sunucudan tazeliyor. Anahtarın KENDİSİ değişmiyor — değişseydi eski
 * kayıt tarayıcıda sonsuza kadar çöp olarak kalırdı.
 */
const ALL_USERS_CACHE_VERSION = '2';
const ALL_USERS_VERSION_KEY = 'c4e_all_users_cache_v';

function allUsersCacheIsStale(): boolean {
  try {
    return localStorage.getItem(ALL_USERS_VERSION_KEY) !== ALL_USERS_CACHE_VERSION;
  } catch {
    return false;
  }
}

function markAllUsersCacheFresh(): void {
  try {
    localStorage.setItem(ALL_USERS_VERSION_KEY, ALL_USERS_CACHE_VERSION);
  } catch {}
}

export function loadStoredAllUsers(): UserProfile[] {
  try {
    // Sürümü eski olan önbellek bir kez atılıyor: içinde eski hatadan kalma
    // çapraz yazılmış satırlar olabilir.
    if (allUsersCacheIsStale()) {
      localStorage.removeItem('c4e_all_users_cache');
      markAllUsersCacheFresh();
      const self = loadStoredProfile();
      return self ? [normalizeProfile(self)] : [];
    }

    const raw = localStorage.getItem('c4e_all_users_cache');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(normalizeProfile);
      }
    }
  } catch {}
  const local = loadStoredProfile();
  return local ? [normalizeProfile(local)] : [];
}

export function saveStoredAllUsers(users: UserProfile[]): void {
  try {
    localStorage.setItem('c4e_all_users_cache', JSON.stringify(users));
  } catch {}
}

export function normalizeProfile(raw: any): UserProfile {
  if (!raw) return raw;
  let cf: Record<string, any> = {};
  if (typeof raw.custom_fields === 'string') {
    try {
      cf = JSON.parse(raw.custom_fields);
    } catch {
      cf = {};
    }
  } else if (typeof raw.custom_fields === 'object' && raw.custom_fields !== null) {
    cf = { ...raw.custom_fields };
  }

  const website = raw.website || cf.website || undefined;

  let pinnedRepos: GitHubRepo[] = [];
  if (Array.isArray(raw.pinned_repos) && raw.pinned_repos.length > 0) {
    pinnedRepos = raw.pinned_repos;
  } else if (typeof raw.pinned_repos === 'string') {
    try {
      const parsed = JSON.parse(raw.pinned_repos);
      if (Array.isArray(parsed) && parsed.length > 0) pinnedRepos = parsed;
    } catch {}
  }
  if (pinnedRepos.length === 0) {
    if (Array.isArray(cf.pinned_repos) && cf.pinned_repos.length > 0) {
      pinnedRepos = cf.pinned_repos;
    } else if (typeof cf.pinned_repos === 'string') {
      try {
        const parsed = JSON.parse(cf.pinned_repos);
        if (Array.isArray(parsed) && parsed.length > 0) pinnedRepos = parsed;
      } catch {}
    }
  }

  let badges: BadgeItem[] = [];
  if (Array.isArray(raw.badges) && raw.badges.length > 0) {
    badges = raw.badges;
  } else if (Array.isArray(cf.badges) && cf.badges.length > 0) {
    badges = cf.badges;
  } else if (typeof cf.badges === 'string') {
    try {
      const parsed = JSON.parse(cf.badges);
      if (Array.isArray(parsed)) badges = parsed;
    } catch {}
  } else if (typeof raw.badges === 'string') {
    try {
      const parsed = JSON.parse(raw.badges);
      if (Array.isArray(parsed)) badges = parsed;
    } catch {}
  }

  // Fallback: Check local stored cache so real-time sync never inadvertently wipes out badges
  if (badges.length === 0 && (raw.id || raw.username)) {
    try {
      const localProfile = loadStoredProfile();
      if (
        localProfile &&
        (localProfile.id === raw.id ||
          (localProfile.username &&
            raw.username &&
            localProfile.username.toLowerCase() === raw.username.toLowerCase()))
      ) {
        if (Array.isArray(localProfile.badges) && localProfile.badges.length > 0) {
          badges = localProfile.badges;
        } else if (
          localProfile.custom_fields?.badges &&
          Array.isArray(localProfile.custom_fields.badges) &&
          localProfile.custom_fields.badges.length > 0
        ) {
          badges = localProfile.custom_fields.badges;
        }
      }
    } catch {}
  }

  const betaStatus = raw.betaStatus || cf.betaStatus;
  const betaContact = raw.betaContact || cf.betaContact;
  const isBanned = raw.isBanned !== undefined ? raw.isBanned : cf.isBanned;
  const banReason = raw.banReason || cf.banReason;
  const suspendedUntil = raw.suspendedUntil || cf.suspendedUntil;

  let subscription = raw.subscription !== undefined ? raw.subscription : cf.subscription;
  if (subscription && typeof subscription === 'object') {
    if (subscription.isActive === false || (!subscription.planId && !subscription.planName)) {
      subscription = { ...subscription, isActive: false };
    }
  }

  // Profile theme (Spark gradient studio). Always re-validated on the way in: the record may
  // have been written by another user's browser.
  const rawTheme = raw.profile_theme ?? cf.profile_theme ?? null;
  const parsedTheme = normalizeProfileTheme(rawTheme);
  const profileTheme = parsedTheme ? parsedTheme : rawTheme ? sanitizeProfileTheme(rawTheme) : undefined;

  // Supporter tier is a BACKEND-CONTROLLED column: it is the single source of truth for the
  // paid Spark perks. `role`/`badges`/`subscription` are user editable and must never grant
  // perks on their own (they are still rendered, they just do not authorise anything).
  const supporterTier = String(raw.supporter_tier ?? cf.supporter_tier ?? 'none').toLowerCase().trim();
  const isSparkSupporter = supporterTier === 'spark';

  if (isSparkSupporter) {
    const hasSparkBadge = badges.some(
      (b) => b.id === 'spark' || b.id === 'c4e_spark' || (b.label || '').toLowerCase().includes('spark')
    );
    if (!hasSparkBadge) {
      badges.push({
        id: 'spark',
        label: 'Spark Destekçi',
        color: '#f59e0b',
        icon: 'sparkles',
        description:
          'Code4Ever Bağışçısı özel Spark Destekçi rozetidir. 250MB tek seferde dosya yükleme ayrıcalığı ve altın parıltı tanır.'
      });
    }
  }

  if (betaStatus === 'approved') {
    const hasBeta = badges.some(
      (b) =>
        b.id === 'beta_home' ||
        b.id === 'beta' ||
        b.icon === 'home' ||
        (b.label || '').toLowerCase().includes('beta')
    );
    if (!hasBeta) {
      badges.push({
        id: 'beta_home',
        label: 'Kapalı Beta Katılımcısı',
        color: '#10b981',
        icon: 'home',
        description:
          'Code4Ever platformunun ilk kapalı beta test sürecine katılarak platformun gelişimine öncülük eden ayrıcalıklı geliştirici.'
      });
    }
  }

  if (raw.verified) {
    const hasVerified = badges.some(
      (b) => (b.label || '').toLowerCase().includes('doğrulanmış') || (b.id || '').toLowerCase().includes('verified')
    );
    if (!hasVerified) {
      badges.push({
        id: 'verified_dev',
        label: 'Doğrulanmış Geliştirici',
        color: '#06b6d4',
        icon: 'check',
        description: 'Code4Ever tarafından kimliği ve geliştirici yetkinliği doğrulanmış resmi hesap rozetidir.'
      });
    }
  }

  return {
    ...raw,
    website,
    pinned_repos: pinnedRepos,
    badges,
    betaStatus,
    betaContact,
    isBanned,
    banReason,
    suspendedUntil,
    subscription,
    supporter_tier: supporterTier,
    profile_theme: profileTheme,
    custom_fields: {
      ...cf,
      website: website || '',
      pinned_repos: pinnedRepos,
      badges,
      betaStatus,
      betaContact,
      subscription,
      supporter_tier: supporterTier,
      profile_theme: profileTheme
    }
  };
}

export function subscribeToAllUsers(onUpdate: (users: UserProfile[]) => void): () => void {
  const client = getSupabaseClient();
  if (!client) {
    const local = loadStoredAllUsers();
    onUpdate(local);
    return () => {};
  }

  client.from('profiles').select(PROFILE_SELECT).then(({ data }) => {
    if (data) {
      const normalized = data.map(normalizeProfile);
      saveStoredAllUsers(normalized);
      onUpdate(normalized);
    }
  });

  const channel = client
    .channel('public:profiles')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, async () => {
      const { data } = await client.from('profiles').select(PROFILE_SELECT);
      if (data) {
        const normalized = data.map(normalizeProfile);
        saveStoredAllUsers(normalized);
        onUpdate(normalized);
      }
    })
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}

export const ALLOWED_PROFILE_COLUMNS = new Set([
  'id',
  'username',
  'display_name',
  'avatar_url',
  'banner_url',
  'bio',
  'role',
  'verified',
  'email',
  'website',
  'pinned_repos',
  'theme_color',
  'accent_color',
  'profile_theme',
  'supporter_tier',
  'joined_communities',
  'custom_fields',
  'is_admin',
  'saved_post_ids',
  'allow_group_invites',
  'show_liked_posts',
  'is_online',
  'last_seen_at',
  'integrations',
  'created_at',
  'updated_at'
]);

/**
 * Bir üyenin profil satırını güncelle.
 *
 * ÖNEMLİ — BURADA HER ŞEY `userId` İLE SINIRLIDIR.
 *
 * Bu işlev yalnızca kendi profilin için değil, yönetici panelinden BAŞKA üyeler için de
 * çağrılıyor (yasaklama, abonelik atama, rozet verme). Eskiden eksik alanlar için sırayla
 * `targetUser` → `local` yedeklerine düşülüyordu; `local` ise OTURUM SAHİBİNİN tarayıcıda
 * saklı profili. Sonucu şuydu: bir yönetici, vitrini hiç dolu olmayan bir üyeye rozet
 * verdiğinde o üyenin satırına YÖNETİCİNİN `pinned_repos`, `website` ve `subscription`
 * değerleri yazılıyordu. Bildirilen "başkasının profilinde benim vitrinim görünüyor"
 * hatası buydu — ve sunucu tarafında kalıcı olduğu için herkese görünüyordu.
 *
 * Kural: `userId` oturum sahibinin kimliği DEĞİLSE, oturum sahibinin hiçbir verisi bu
 * yükün parçası olamaz. Hedefin kendi verisi yoksa doğru yanıt "dokunma"dır, "benimkini
 * koy" değil. Eşleştirme de yalnızca kimlikle yapılır: kullanıcı adıyla eşleştirmek, adı
 * tutan iki ayrı satırı birbirine karıştırmanın yoluydu.
 */
export async function updateUserProfileInSupabase(userId: string, updateData: Partial<UserProfile>): Promise<{ success: boolean; error?: string }> {
  const local = loadStoredProfile();
  const cachedUsers = loadStoredAllUsers();

  if (!userId) {
    return { success: false, error: 'Profil güncellemesi için kimlik gerekli.' };
  }

  // Oturum sahibi gerçekten bu satırın sahibi mi? Aşağıdaki her "kendi verimden tamamla"
  // adımı yalnızca bu doğruysa çalışır.
  const isSelf = Boolean(local && local.id && local.id === userId);

  // Hedef yalnızca kimlikle bulunur. Kullanıcı adı eşleşmesi kasten yok: yükteki ad
  // başkasına aitse eski kod yanlış satırı "hedef" sayıyordu.
  let targetUser = isSelf ? local : cachedUsers.find((u) => u.id === userId);

  /*
   * ÖNBELLEKTE YOKSA SATIRI VERİTABANINDAN OKU.
   *
   * `custom_fields` kolonu aşağıda her zaman yazılıyor. Hedefin mevcut alanlarını
   * bilmeden yazmak, onları `{}` ile silmek demek. Oturum sahibinin verisiyle doldurmak
   * (eski davranış) ise bu hatanın kaynağıydı. Doğrusu: gerçek satırı okuyup onun
   * üzerine birleştirmek.
   */
  if (!targetUser) {
    try {
      const client = getSupabaseClient();
      if (client) {
        const { data } = await client
          .from('profiles')
          .select(PUBLIC_PROFILE_COLUMNS as '*')
          .eq('id', userId)
          .limit(1)
          .maybeSingle();
        if (data) targetUser = normalizeProfile(data);
      }
    } catch {
      // Okuma başarısızsa aşağıda yalnızca yükün kendisi gönderilir; başka bir üyenin
      // verisi asla ikame edilmez.
    }
  }

  // Mevcut custom_fields YALNIZCA hedefin kendisinden okunur.
  let existingCustomFields: Record<string, any> = {};
  const cfSource = targetUser?.custom_fields;
  if (typeof cfSource === 'string') {
    try { existingCustomFields = JSON.parse(cfSource); } catch {}
  } else if (typeof cfSource === 'object' && cfSource !== null) {
    existingCustomFields = { ...cfSource };
  }

  // Safely parse update custom_fields
  let updateCustomFields: Record<string, any> = {};
  if (typeof updateData.custom_fields === 'string') {
    try { updateCustomFields = JSON.parse(updateData.custom_fields); } catch {}
  } else if (typeof updateData.custom_fields === 'object' && updateData.custom_fields !== null) {
    updateCustomFields = { ...updateData.custom_fields };
  }

  const mergedCustomFields: Record<string, any> = {
    ...existingCustomFields,
    ...updateCustomFields
  };

  /*
   * YEDEKLER YALNIZCA HEDEFİN KENDİ VERİSİNDEN GELİR.
   *
   * `local?.website` / `local?.pinned_repos` yedekleri buradan kaldırıldı: yönetici başka
   * bir üyeyi güncellediğinde kendi sitesini ve vitrinini o üyenin satırına yazıyorlardı.
   * Hiçbir meşru kaynak yoksa değer `undefined` kalır ve o kolona HİÇ dokunulmaz — boşluğu
   * oturum sahibinin verisiyle doldurmaktan iyisi, boş bırakmaktır.
   */
  const finalWebsite =
    updateData.website !== undefined
      ? updateData.website
      : updateCustomFields.website !== undefined
      ? updateCustomFields.website
      : existingCustomFields.website !== undefined
      ? existingCustomFields.website
      : targetUser?.website;

  const rawFinalPinned =
    updateData.pinned_repos !== undefined
      ? updateData.pinned_repos
      : updateCustomFields.pinned_repos !== undefined
      ? updateCustomFields.pinned_repos
      : existingCustomFields.pinned_repos !== undefined
      ? existingCustomFields.pinned_repos
      : targetUser?.pinned_repos;

  // `undefined` = "bu güncellemenin vitrinle ilgisi yok". Boş dizi ile aynı şey değil:
  // boş dizi yazmak, hedefin mevcut vitrinini silmek olurdu.
  let finalPinnedRepos: GitHubRepo[] | undefined;
  if (Array.isArray(rawFinalPinned)) {
    finalPinnedRepos = rawFinalPinned;
  } else if (typeof rawFinalPinned === 'string') {
    try {
      const parsed = JSON.parse(rawFinalPinned);
      finalPinnedRepos = Array.isArray(parsed) ? parsed : [];
    } catch {
      finalPinnedRepos = [];
    }
  }

  if (finalWebsite !== undefined) {
    mergedCustomFields.website = finalWebsite;
  }
  if (finalPinnedRepos !== undefined) {
    mergedCustomFields.pinned_repos = finalPinnedRepos;
  }

  /*
   * Rozetler de aynı kuralla korunur. Son yedekteki `|| !userId` koşulu kaldırıldı:
   * kimlik boşken oturum sahibinin rozetlerini yüke koymak, yanlış satıra yönetici
   * rozeti basmanın yoluydu (kimlik boşsa artık işlev en başta geri dönüyor).
   */
  const finalBadges: BadgeItem[] | undefined = Array.isArray(updateData.badges)
    ? updateData.badges
    : (Array.isArray(targetUser?.badges) && targetUser.badges.length > 0)
    ? targetUser.badges
    : (Array.isArray(existingCustomFields.badges) && existingCustomFields.badges.length > 0)
    ? existingCustomFields.badges
    : (isSelf && Array.isArray(local.badges) && local.badges.length > 0)
    ? local.badges
    : undefined;

  if (finalBadges !== undefined) {
    mergedCustomFields.badges = finalBadges;
  }

  if (updateData.betaStatus !== undefined) {
    mergedCustomFields.betaStatus = updateData.betaStatus;
  }
  if (updateData.betaContact !== undefined) {
    mergedCustomFields.betaContact = updateData.betaContact;
  }
  if ('subscription' in updateData) {
    if (!updateData.subscription) {
      mergedCustomFields.subscription = { planId: '', planName: '', isActive: false, assignedAt: '', expiresAt: '' };
    } else {
      mergedCustomFields.subscription = updateData.subscription;
    }
  }
  if (updateData.isBanned !== undefined) {
    mergedCustomFields.isBanned = updateData.isBanned;
  }
  if (updateData.banReason !== undefined) {
    mergedCustomFields.banReason = updateData.banReason;
  }
  if (updateData.suspendedUntil !== undefined) {
    mergedCustomFields.suspendedUntil = updateData.suspendedUntil;
  }

  // `local?.subscription` yedeği kaldırıldı: yöneticinin kendi aboneliğini güncellediği
  // üyeye devretmesi demekti.
  const resolvedSubscription = ('subscription' in updateData)
    ? (updateData.subscription || { planId: '', planName: '', isActive: false, assignedAt: '', expiresAt: '' })
    : (targetUser?.subscription || mergedCustomFields.subscription);

  /*
   * Taban nesne yalnızca HEDEF olabilir. Eski `|| local` yedeği, önbellekte bulunmayan bir
   * üyeyi güncellerken oturum sahibinin TÜM profilini o üyenin kaydının temeli yapıyordu.
   */
  const updatedUser: UserProfile = {
    ...((targetUser || {}) as UserProfile),
    ...updateData,
    id: userId,
    ...(finalBadges !== undefined ? { badges: finalBadges } : {}),
    ...(finalWebsite ? { website: finalWebsite } : {}),
    ...(finalPinnedRepos !== undefined ? { pinned_repos: finalPinnedRepos } : {}),
    subscription: resolvedSubscription,
    custom_fields: mergedCustomFields
  };

  // Tarayıcıda saklı "benim profilim" kaydı yalnızca gerçekten benim satırım
  // güncellendiğinde değişir. Eski koşuldaki kullanıcı adı eşleşmesi ve `!local.id`
  // yedeği, başkasının güncellemesini kendi profilimin üzerine yazabiliyordu.
  if (isSelf) {
    saveStoredProfile(updatedUser);
  }

  // Also update cached allUsers so other views reflect the update immediately
  try {
    // Yalnızca kimlikle: kullanıcı adı eşleşmesi yanlış satırı güncelliyordu.
    const idx = cachedUsers.findIndex((u) => u.id === userId);
    if (idx !== -1) {
      cachedUsers[idx] = {
        ...cachedUsers[idx],
        ...updateData,
        id: userId,
        ...(finalBadges !== undefined ? { badges: finalBadges } : {}),
        ...(finalWebsite ? { website: finalWebsite } : {}),
        ...(finalPinnedRepos !== undefined ? { pinned_repos: finalPinnedRepos } : {}),
        subscription: resolvedSubscription,
        custom_fields: mergedCustomFields
      };
      saveStoredAllUsers(cachedUsers);
    } else {
      cachedUsers.push(updatedUser);
      saveStoredAllUsers(cachedUsers);
    }
  } catch {}

  // Map frontend fields to PostgreSQL table column names
  const sanitizedUpdate: Record<string, any> = {
    updated_at: new Date().toISOString()
  };

  /*
   * `custom_fields` kolonuna yalnızca birleştirilecek bir tabanımız varsa dokunulur.
   * Hedef satırı ne önbellekte ne de veritabanında bulunamadıysa ve yük de custom_fields
   * taşımıyorsa, burada `{}` yazmak üyenin mevcut alanlarını silmek olurdu.
   */
  if (targetUser || updateData.custom_fields !== undefined) {
    sanitizedUpdate.custom_fields = mergedCustomFields;
  }

  if ('isAdmin' in updateData) {
    sanitizedUpdate.is_admin = Boolean(updateData.isAdmin);
  }
  if ('savedPostIds' in updateData) {
    sanitizedUpdate.saved_post_ids = updateData.savedPostIds || [];
  }

  for (const [key, val] of Object.entries(updateData)) {
    if (ALLOWED_PROFILE_COLUMNS.has(key)) {
      sanitizedUpdate[key] = val;
    }
  }

  if (finalPinnedRepos !== undefined) {
    sanitizedUpdate.pinned_repos = finalPinnedRepos;
  }
  if (finalWebsite !== undefined) {
    sanitizedUpdate.website = finalWebsite;
  }

  return resilientSupabaseUpdate('profiles', 'id', userId, sanitizedUpdate);
}

export async function deleteUserFromSupabase(userId: string): Promise<void> {
  // Deletion runs through the authenticated Supabase client so Row Level Security decides
  // (own account or administrator). The previous raw REST fallback authenticated with the
  // public anon key, which only worked because every table allowed anonymous deletes.
  const client = getSupabaseClient();
  if (!client) return;

  try {
    const { error } = await client.from('profiles').delete().eq('id', userId);
    if (error) {
      console.warn('Supabase user delete error:', error.message || error);
    }
  } catch (err) {
    console.warn('Supabase user delete exception:', err);
  }
}

// -------------------------------------------------------------
// PLATFORM SETTINGS & CLOSED BETA
// -------------------------------------------------------------

export function loadStoredBetaSettings(): ClosedBetaSettings {
  const data = localStorage.getItem(STORAGE_KEYS.CLOSED_BETA);
  if (data) {
    try {
      return JSON.parse(data);
    } catch {
      return { isActive: false };
    }
  }
  return { isActive: false };
}

export function saveClosedBetaSettings(settings: ClosedBetaSettings): void {
  localStorage.setItem(STORAGE_KEYS.CLOSED_BETA, JSON.stringify(settings));
}

export const DEFAULT_SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'plan_free',
    name: 'Geliştirici (Ücretsiz)',
    price: '₺0',
    period: 'Süresiz',
    description: 'Tüm açık kaynak geliştiriciler için temel sosyal akış ve kod paylaşım paketi.',
    features: ['Sınırsız Kod Paylaşımı', 'Açık Kaynak Topluluklarına Katılım', 'Genel Proje Vitrini'],
    badgeId: 'normal_user',
    badgeLabel: 'Normal Kullanıcı',
    badgeColor: '#71717a',
    badgeIcon: 'star',
    isActive: true
  },
  {
    id: 'plan_git_plus',
    name: 'Git+ Destekçi',
    price: '₺49',
    period: 'Aylık',
    description: 'Code4Ever açık kaynak ekosistemine katkı sağlayan ve profilini öne çıkarmak isteyen geliştiriciler için.',
    features: ['Git+ Turuncu Rozet', '100MB Tek Seferde Kod Yükleme', 'Özel Proje Vitrini Oluşturma', 'Topluluk Kurma & Yönetme Yetkisi'],
    badgeId: 'git_plus',
    badgeLabel: 'Git+',
    badgeColor: '#f97316',
    badgeIcon: 'git',
    isActive: true
  },
  {
    id: 'plan_enterprise',
    name: 'Code4Ever Enterprise',
    price: '₺199',
    period: 'Aylık',
    description: 'Topluluk liderleri, sponsorlar ve kıdemli geliştiriciler için tam yetki paketi.',
    features: ['Code4Ever Yetkilisi Rozeti', 'Tüm Pro & Git+ Özellikleri', 'Onaylı Topluluk Rozeti Tanımlama', 'Öncelikli 7/24 Destek Hattı'],
    badgeId: 'c4e_admin',
    badgeLabel: 'Code4Ever Yetkilisi',
    badgeColor: '#a855f7',
    badgeIcon: 'check',
    isActive: true
  }
];

export function loadStoredSubscriptionPlans(): SubscriptionPlan[] {
  const data = localStorage.getItem(STORAGE_KEYS.SUBSCRIPTIONS);
  if (data) {
    try {
      return JSON.parse(data);
    } catch {
      return DEFAULT_SUBSCRIPTION_PLANS;
    }
  }
  return DEFAULT_SUBSCRIPTION_PLANS;
}

export function saveSubscriptionPlans(plans: SubscriptionPlan[]): void {
  localStorage.setItem(STORAGE_KEYS.SUBSCRIPTIONS, JSON.stringify(plans));
}

export const DEFAULT_BADGE_DEFINITIONS: BadgeDefinition[] = [
  {
    id: 'c4e_dev',
    label: 'Code4Ever Developer',
    description: 'Code4Ever platformunun geliştirilmesine katkıda bulunan yazılımcı rozeti.',
    color: '#ef4444',
    icon: 'code',
    weight: 10,
    isDefault: true
  },
  {
    id: 'c4e_admin',
    label: 'Code4Ever Yetkilisi',
    description: 'Code4Ever yönetim ekibine verilen resmi yetkili unvan rozeti.',
    color: '#a855f7',
    icon: 'check',
    weight: 9,
    isDefault: true
  },
  {
    id: 'git_plus',
    label: 'Git+',
    description: 'Code4Ever projesine destek veren geliştiricilere verilen rozet.',
    color: '#f97316',
    icon: 'git',
    weight: 8,
    isDefault: true
  },
  {
    id: 'verified_dev',
    label: 'Doğrulanmış Geliştirici',
    description: 'Kimliği doğrulanmış üyelere verilen onay rozeti.',
    color: '#06b6d4',
    icon: 'check',
    weight: 8,
    isDefault: true
  },
  {
    id: 'spark',
    label: 'Spark Destekçi',
    description: 'Code4Ever açık kaynak projesine maddi destekte bulunan özel Spark destekçi rozetidir. 250MB tek seferde dosya yükleme ayrıcalığı tanır.',
    color: '#f59e0b',
    icon: 'sparkles',
    weight: 7,
    isDefault: true
  },
  {
    id: 'beta_home',
    label: 'Kapalı Beta Katılımcısı',
    description: 'Code4Ever platformunun erken aşama kapalı beta test sürecine katılıp platforma destek veren üyelere verilen yeşil ev rozetidir.',
    color: '#10b981',
    icon: 'home',
    weight: 6,
    isDefault: true
  },
  {
    id: 'normal_user',
    label: 'Normal Kullanıcı',
    description: 'Code4Ever kayıtlı aktif üye rozeti.',
    color: '#71717a',
    icon: 'star',
    weight: 1,
    isDefault: true
  }
];

export function loadStoredBadgeDefinitions(): BadgeDefinition[] {
  const data = localStorage.getItem(STORAGE_KEYS.BADGES);
  if (data) {
    try {
      const parsed: BadgeDefinition[] = JSON.parse(data);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const ids = new Set(parsed.map((b) => b.id));
        const merged = [...parsed];
        DEFAULT_BADGE_DEFINITIONS.forEach((def) => {
          if (!ids.has(def.id)) {
            merged.push(def);
          }
        });
        return merged;
      }
    } catch {
      return DEFAULT_BADGE_DEFINITIONS;
    }
  }
  return DEFAULT_BADGE_DEFINITIONS;
}

export function saveBadgeDefinitions(badges: BadgeDefinition[]): void {
  localStorage.setItem(STORAGE_KEYS.BADGES, JSON.stringify(badges));
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  brandTitle: 'Code4Ever Platform',
  brandDomain: 'lanux.online',
  brandDescription: 'Açık Kaynak Geliştirici Topluluğu & Kod Paylaşım Ağı',
  brandSlogan: 'Kodla, Paylaş, Büyü'
};

export function loadStoredPlatformSettings(): PlatformSettings {
  const data = localStorage.getItem(STORAGE_KEYS.PLATFORM);
  if (data) {
    try {
      return JSON.parse(data);
    } catch {
      return DEFAULT_PLATFORM_SETTINGS;
    }
  }
  return DEFAULT_PLATFORM_SETTINGS;
}

export function savePlatformSettings(settings: PlatformSettings): void {
  localStorage.setItem(STORAGE_KEYS.PLATFORM, JSON.stringify(settings));
}

export function loadLanguage(): 'tr' | 'en' {
  const saved = localStorage.getItem(STORAGE_KEYS.LANG);
  return saved === 'en' ? 'en' : 'tr';
}

export function saveLanguage(lang: 'tr' | 'en'): void {
  localStorage.setItem(STORAGE_KEYS.LANG, lang);
}

export function saveGitHubToken(token: string): void {
  localStorage.setItem(STORAGE_KEYS.GH_TOKEN, token);
}

export function getGitHubToken(): string | null {
  return localStorage.getItem(STORAGE_KEYS.GH_TOKEN);
}

// -------------------------------------------------------------
// REAL-TIME PRESENCE (ONLINE / OFFLINE STATUS)
// -------------------------------------------------------------

export function subscribeToOnlinePresence(
  currentUser: UserProfile,
  onPresenceUpdate: (onlineUsernames: Set<string>) => void
): () => void {
  const client = getSupabaseClient();
  const cleanSelf = (currentUser?.username || '').toLowerCase().trim();

  if (!client || !cleanSelf) {
    onPresenceUpdate(new Set(cleanSelf ? [cleanSelf] : []));
    return () => {};
  }

  const channel = client.channel('online_presence_hub', {
    config: {
      presence: {
        key: cleanSelf
      }
    }
  });

  const syncState = () => {
    const state = channel.presenceState();
    const onlineSet = new Set<string>();
    Object.keys(state).forEach((key) => {
      if (key) onlineSet.add(key.toLowerCase().trim());
    });
    if (cleanSelf) onlineSet.add(cleanSelf);
    onPresenceUpdate(onlineSet);
  };

  channel
    .on('presence', { event: 'sync' }, syncState)
    .on('presence', { event: 'join' }, syncState)
    .on('presence', { event: 'leave' }, syncState)
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try {
          await channel.track({
            username: cleanSelf,
            display_name: currentUser.display_name,
            online_at: new Date().toISOString()
          });
        } catch (e) {
          console.warn('Presence track error:', e);
        }
      }
    });

  // Heartbeat to keep presence alive every 20 seconds
  const heartbeat = setInterval(async () => {
    try {
      await channel.track({
        username: cleanSelf,
        display_name: currentUser.display_name,
        online_at: new Date().toISOString()
      });
    } catch {}
  }, 20000);

  return () => {
    clearInterval(heartbeat);
    channel.untrack().catch(() => {});
    client.removeChannel(channel);
  };
}

// -------------------------------------------------------------
// REAL-TIME E2EE MESSAGES & GROUPS ENGINE
// -------------------------------------------------------------

const activeChatChannels = new Map<string, any>();

function getOrCreateChatChannel(conversationId: string) {
  const client = getSupabaseClient();
  if (!client) return null;
  const cleanId = (conversationId || 'general').trim().toLowerCase();
  const topic = `c4e_room_${cleanId}`;

  if (activeChatChannels.has(cleanId)) {
    const existing = activeChatChannels.get(cleanId);
    if (existing && existing.state !== 'closed') {
      return existing;
    }
  }

  const channel = client.channel(topic);
  activeChatChannels.set(cleanId, channel);
  return channel;
}

/*
 * SOHBET SİLME İŞARETLERİ.
 *
 * İkili bir sohbette "sohbeti sil" karşı tarafın kopyasını silemez; `messages` tablosunda
 * DELETE yalnızca kendi mesajlarınıza açık (messages_delete_sender) ve öyle de kalmalı —
 * aksi hâlde biri karşısındakinin yazdıklarını yok edebilirdi.
 *
 * Bu yüzden silme iki parçalı: KENDİ mesajlarınız veritabanından gerçekten siliniyor,
 * sohbetin tamamı ise sizin tarafınızda bir TARİH İŞARETİyle kapanıyor. O tarihten eski
 * her mesaj, nereden gelirse gelsin (yerel kopya ya da sunucudan yeniden çekim), sizin
 * ekranınıza bir daha girmiyor. Yeni bir mesaj gelirse sohbet kendiliğinden geri dönüyor;
 * "sil" bir engelleme değil, bir temizlik.
 */
export function loadConversationClearMarks(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CLEARED_CONVERSATIONS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
    }
  } catch {}
  return {};
}

export function getConversationClearedAt(conversationId: string): number {
  const stamp = loadConversationClearMarks()[conversationId];
  if (!stamp) return 0;
  const time = new Date(stamp).getTime();
  return Number.isFinite(time) ? time : 0;
}

export function markConversationCleared(conversationId: string, when = new Date()): void {
  try {
    const marks = loadConversationClearMarks();
    marks[conversationId] = when.toISOString();
    localStorage.setItem(STORAGE_KEYS.CLEARED_CONVERSATIONS, JSON.stringify(marks));
  } catch {}
}

export function unmarkConversationCleared(conversationId: string): void {
  try {
    const marks = loadConversationClearMarks();
    if (!(conversationId in marks)) return;
    delete marks[conversationId];
    localStorage.setItem(STORAGE_KEYS.CLEARED_CONVERSATIONS, JSON.stringify(marks));
  } catch {}
}

/** Silme işaretinden eski mesajları eler. Tek süzgeç, her yazma ve okuma yolunda. */
function dropClearedMessages(conversationId: string, messages: ChatMessage[]): ChatMessage[] {
  const clearedAt = getConversationClearedAt(conversationId);
  if (!clearedAt) return messages;
  return messages.filter((m) => {
    const t = new Date(m?.created_at || 0).getTime();
    return Number.isFinite(t) && t > clearedAt;
  });
}

export function loadStoredMessages(conversationId: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEYS.MESSAGES}_${conversationId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return dropClearedMessages(
          conversationId,
          parsed.filter(
            (m) => m && typeof m === 'object' && m.id && m.sender_username && !(m as any).action
          )
        );
      }
    }
  } catch {}
  return [];
}

export function saveStoredMessages(conversationId: string, messages: ChatMessage[]): void {
  try {
    const valid = dropClearedMessages(
      conversationId,
      (messages || []).filter(
        (m) => m && typeof m === 'object' && m.id && m.sender_username && !(m as any).action
      )
    );
    localStorage.setItem(`${STORAGE_KEYS.MESSAGES}_${conversationId}`, JSON.stringify(valid));
  } catch {}
}

/**
 * Scans all conversation IDs and last messages for the given username.
 */
export function getActiveConversationsMap(currentUsername: string): Record<string, { lastMessage: ChatMessage; otherUsername: string }> {
  const cleanUser = (currentUsername || '').toLowerCase().trim();
  const map: Record<string, { lastMessage: ChatMessage; otherUsername: string }> = {};

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(`${STORAGE_KEYS.MESSAGES}_dm_`)) {
        const convId = key.replace(`${STORAGE_KEYS.MESSAGES}_`, '');
        if (convId.toLowerCase().includes(cleanUser)) {
          const parts = convId.replace('dm_', '').split('_');
          const other = parts.find((p) => p.toLowerCase() !== cleanUser) || parts[0];
          const messages = loadStoredMessages(convId);
          if (messages.length > 0) {
            const lastMsg = messages[messages.length - 1];
            map[convId] = {
              lastMessage: lastMsg,
              otherUsername: other
            };
          }
        }
      }
    }
  } catch {}

  return map;
}

/**
 * Fetches user's conversation threads from Supabase messages table and synchronizes with local storage.
 */
export async function fetchUserConversationsFromSupabase(
  currentUsername: string
): Promise<Record<string, { lastMessage: ChatMessage; otherUsername: string }>> {
  const cleanUser = (currentUsername || '').toLowerCase().trim();
  const map = getActiveConversationsMap(cleanUser);
  const client = getSupabaseClient();
  if (!client || !cleanUser) return map;

  try {
    const { data, error } = await client
      .from('messages')
      .select('*')
      .or(`sender_username.ilike.${cleanUser},conversation_id.ilike.%${cleanUser}%`)
      .order('created_at', { ascending: true })
      .limit(400);

    if (!error && Array.isArray(data) && data.length > 0) {
      const convMap = new Map<string, ChatMessage[]>();
      data.forEach((item: any) => {
        if (item && item.conversation_id && item.id) {
          const cid = item.conversation_id;
          const list = convMap.get(cid) || [];
          list.push(item as ChatMessage);
          convMap.set(cid, list);
        }
      });

      convMap.forEach((msgs, convId) => {
        const localMsgs = loadStoredMessages(convId);
        const idMap = new Map<string, ChatMessage>();
        localMsgs.forEach((m) => idMap.set(m.id, m));
        msgs.forEach((m) => idMap.set(m.id, m));
        const merged = Array.from(idMap.values()).sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        saveStoredMessages(convId, merged);

        if (convId.startsWith('dm_')) {
          const parts = convId.replace('dm_', '').split('_');
          const other = parts.find((p) => p.toLowerCase() !== cleanUser) || parts[0];
          /*
           * Önizleme SÜZÜLMÜŞ listeden okunuyor.
           *
           * `merged` sunucudan gelen her satırı taşıyor; sohbet silindiyse bunların
           * eskileri zaten kaydedilmiyor. Ama önizleme burada `merged`'in sonundan
           * alınırsa silinen sohbet, silinmiş mesajının metniyle listede geri belirirdi.
           */
          const visible = loadStoredMessages(convId);
          if (visible.length > 0) {
            map[convId] = {
              lastMessage: visible[visible.length - 1],
              otherUsername: other
            };
          } else {
            delete map[convId];
          }
        }
      });
    }
  } catch (err) {
    console.warn('fetchUserConversationsFromSupabase error:', err);
  }

  return map;
}

export function subscribeToConversationMessages(
  conversationId: string,
  onUpdate: (messages: ChatMessage[]) => void
): () => void {
  const client = getSupabaseClient();
  const localMessages = loadStoredMessages(conversationId);
  onUpdate(localMessages);

  // Helper to cleanly merge and sort messages
  const mergeAndEmit = (incoming: ChatMessage[]) => {
    const current = loadStoredMessages(conversationId);
    const map = new Map<string, ChatMessage>();
    current.forEach((m) => map.set(m.id, m));
    incoming.forEach((m) => map.set(m.id, m));

    const merged = Array.from(map.values()).sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    saveStoredMessages(conversationId, merged);
    onUpdate(merged);
  };

  const removeAndEmit = (messageId: string) => {
    const current = loadStoredMessages(conversationId);
    const filtered = current.filter((m) => m.id !== messageId);
    saveStoredMessages(conversationId, filtered);
    onUpdate(filtered);
  };

  const updateAndEmit = (messageId: string, updatedFields: Partial<ChatMessage>) => {
    const current = loadStoredMessages(conversationId);
    const updated = current.map((m) => (m.id === messageId ? { ...m, ...updatedFields } : m));
    saveStoredMessages(conversationId, updated);
    onUpdate(updated);
  };

  // Same-window broadcast event listener
  const handleCustomEvent = (e: any) => {
    if (e.detail) {
      if (e.detail.action === 'delete_msg' && e.detail.conversation_id === conversationId) {
        removeAndEmit(e.detail.messageId);
      } else if (e.detail.action === 'edit_msg' && e.detail.conversation_id === conversationId) {
        updateAndEmit(e.detail.messageId, {
          content: e.detail.content,
          decrypted_text: e.detail.decrypted_text,
          is_edited: true,
          updated_at: new Date().toISOString()
        });
      } else if (e.detail.conversation_id === conversationId && !e.detail.action && e.detail.id && e.detail.sender_username) {
        mergeAndEmit([e.detail]);
      }
    }
  };
  window.addEventListener('c4e_message_broadcast', handleCustomEvent);

  // Multi-tab storage event listener
  const handleStorage = (e: StorageEvent) => {
    if (e.key === `${STORAGE_KEYS.MESSAGES}_${conversationId}`) {
      onUpdate(loadStoredMessages(conversationId));
    }
  };
  window.addEventListener('storage', handleStorage);

  if (!client) {
    return () => {
      window.removeEventListener('c4e_message_broadcast', handleCustomEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }

  // Fetch initial messages from Supabase
  client
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .then(
      ({ data, error }) => {
        if (!error && data && data.length > 0) {
          mergeAndEmit(data as ChatMessage[]);
        }
      },
      () => {}
    );

  // Realtime Broadcast Channel & Postgres Changes
  const channel = getOrCreateChatChannel(conversationId);
  if (channel) {
    channel
      .on('broadcast', { event: 'new_msg' }, ({ payload }: any) => {
        if (payload && (payload as ChatMessage).conversation_id?.toLowerCase() === conversationId.toLowerCase()) {
          mergeAndEmit([payload as ChatMessage]);
        }
      })
      .on('broadcast', { event: 'edit_msg' }, ({ payload }: any) => {
        if (payload && payload.conversation_id?.toLowerCase() === conversationId.toLowerCase() && payload.messageId) {
          updateAndEmit(payload.messageId, {
            content: payload.content,
            decrypted_text: payload.decrypted_text,
            is_edited: true,
            updated_at: new Date().toISOString()
          });
        }
      })
      .on('broadcast', { event: 'delete_msg' }, ({ payload }: any) => {
        if (payload && payload.conversation_id?.toLowerCase() === conversationId.toLowerCase() && payload.messageId) {
          removeAndEmit(payload.messageId);
        }
      })
      .on('broadcast', { event: 'mark_read' }, ({ payload }: any) => {
        if (payload && payload.conversation_id?.toLowerCase() === conversationId.toLowerCase()) {
          const current = loadStoredMessages(conversationId);
          const updated = current.map((m) =>
            m.sender_username !== payload.readerUsername ? { ...m, status: 'read' as const } : m
          );
          saveStoredMessages(conversationId, updated);
          onUpdate(updated);
        }
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`
        },
        (payload: any) => {
          if (payload.new) {
            mergeAndEmit([payload.new as ChatMessage]);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`
        },
        (payload: any) => {
          if (payload.new) {
            updateAndEmit(payload.new.id, payload.new as Partial<ChatMessage>);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`
        },
        (payload: any) => {
          if (payload.old && payload.old.id) {
            removeAndEmit(payload.old.id);
          }
        }
      )
      .subscribe();
  }

  return () => {
    window.removeEventListener('c4e_message_broadcast', handleCustomEvent);
    window.removeEventListener('storage', handleStorage);
  };
}

const userIncomingMessageSubscribers = new Map<string, Set<(msg: ChatMessage) => void>>();
const userIncomingMessageChannels = new Map<string, any>();

/**
 * Global incoming messages listener for active user.
 * Triggered whenever a new message is inserted in Supabase or broadcast that involves the current user,
 * firing audio, mobile vibrate, and desktop/PWA notifications.
 */
export function subscribeToUserIncomingMessages(
  currentUsername: string,
  onIncomingMessage: (msg: ChatMessage) => void
): () => void {
  const cleanUser = (currentUsername || '').toLowerCase().trim();
  if (!cleanUser) return () => {};

  if (!userIncomingMessageSubscribers.has(cleanUser)) {
    userIncomingMessageSubscribers.set(cleanUser, new Set());
  }
  const subscribers = userIncomingMessageSubscribers.get(cleanUser)!;
  subscribers.add(onIncomingMessage);

  const handleIncoming = (newMsg: ChatMessage) => {
    if (!newMsg || (newMsg as any).action || !newMsg.id || !newMsg.sender_username) {
      return;
    }
    if (newMsg.sender_username.toLowerCase() === cleanUser) {
      return; // Ignore own messages
    }

    const convId = (newMsg.conversation_id || '').toLowerCase();
    // Check if DM involves this user OR if user belongs to group
    const isUserDM = convId.startsWith('dm_') && convId.includes(cleanUser);
    const groups = loadStoredGroups();
    const isUserGroup = groups.some(
      (g) => g.id === newMsg.conversation_id && g.members?.some((m) => (m.username || '').toLowerCase() === cleanUser)
    );

    if (isUserDM || isUserGroup) {
      // Store in local storage for that conversation
      const current = loadStoredMessages(newMsg.conversation_id);
      if (!current.some((m) => m.id === newMsg.id)) {
        saveStoredMessages(newMsg.conversation_id, [...current, newMsg]);
      }
      const currentSubs = userIncomingMessageSubscribers.get(cleanUser);
      if (currentSubs) {
        currentSubs.forEach((cb) => {
          try {
            cb(newMsg);
          } catch (err) {
            console.error('Incoming message subscriber error:', err);
          }
        });
      }
    }
  };

  // Same-window broadcast listener
  const handleCustom = (e: any) => {
    if (e.detail && !e.detail.action && e.detail.id && e.detail.sender_username) {
      handleIncoming(e.detail);
    }
  };
  window.addEventListener('c4e_message_broadcast', handleCustom);

  const client = getSupabaseClient();
  if (client && !userIncomingMessageChannels.has(cleanUser)) {
    const channelTopic = `c4e_user_${cleanUser}`;
    const channel = client
      .channel(channelTopic)
      .on('broadcast', { event: 'incoming_msg' }, ({ payload }) => {
        if (payload) handleIncoming(payload as ChatMessage);
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages'
        },
        (payload) => {
          if (payload.new) handleIncoming(payload.new as ChatMessage);
        }
      )
      .subscribe();

    // Global message broadcast subscriber as reliable network fallback
    const globalChannel = client
      .channel(`c4e_global_feed_sub_${cleanUser}`)
      .on('broadcast', { event: 'incoming_msg' }, ({ payload }) => {
        if (payload) handleIncoming(payload as ChatMessage);
      })
      .subscribe();

    userIncomingMessageChannels.set(cleanUser, channel);
  }

  return () => {
    window.removeEventListener('c4e_message_broadcast', handleCustom);
    subscribers.delete(onIncomingMessage);
    if (subscribers.size === 0) {
      userIncomingMessageSubscribers.delete(cleanUser);
      const ch = userIncomingMessageChannels.get(cleanUser);
      if (ch && client) {
        client.removeChannel(ch);
      }
      userIncomingMessageChannels.delete(cleanUser);
    }
  };
}

export async function sendMessageService(message: ChatMessage): Promise<void> {
  const current = loadStoredMessages(message.conversation_id);
  const exists = current.some((m) => m.id === message.id);
  if (!exists) {
    const updated = [...current, message];
    saveStoredMessages(message.conversation_id, updated);
  }

  // Local window event for same-tab instant reactivity
  window.dispatchEvent(new CustomEvent('c4e_message_broadcast', { detail: message }));

  const client = getSupabaseClient();
  if (client) {
    // 1. Broadcast to deterministic room channel
    const roomChannel = getOrCreateChatChannel(message.conversation_id);
    if (roomChannel) {
      if (roomChannel.state === 'joined' || roomChannel.state === 'subscribed') {
        roomChannel.send({
          type: 'broadcast',
          event: 'new_msg',
          payload: message
        });
      } else {
        roomChannel.subscribe((status: string) => {
          if (status === 'SUBSCRIBED') {
            roomChannel.send({
              type: 'broadcast',
              event: 'new_msg',
              payload: message
            });
          }
        });
      }
    }

    // 2. Broadcast to recipient notification channel if direct message
    if (message.conversation_id.toLowerCase().startsWith('dm_')) {
      const parts = message.conversation_id.replace('dm_', '').split('_');
      const otherUsername = parts.find((p) => p.toLowerCase() !== message.sender_username.toLowerCase());
      if (otherUsername) {
        const userNotifyChan = client.channel(`c4e_user_${otherUsername.toLowerCase()}`);
        userNotifyChan.subscribe((status: string) => {
          if (status === 'SUBSCRIBED') {
            userNotifyChan.send({
              type: 'broadcast',
              event: 'incoming_msg',
              payload: message
            }).finally(() => {
              client.removeChannel(userNotifyChan);
            });
          }
        });
      }
    }

    // Global broadcast channel fallback
    const globalChannel = client.channel('c4e_global_msg_feed');
    globalChannel.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        globalChannel.send({
          type: 'broadcast',
          event: 'incoming_msg',
          payload: message
        }).finally(() => {
          client.removeChannel(globalChannel);
        });
      }
    });

    // 3. Database persistence with resilient payload fallback
    try {
      const dbPayload: Record<string, any> = {
        id: message.id,
        conversation_id: message.conversation_id,
        is_group: Boolean(message.is_group),
        sender_id: message.sender_id,
        sender_username: message.sender_username,
        sender_display_name: message.sender_display_name,
        sender_avatar: message.sender_avatar,
        content: message.content,
        media_url: message.media_url || null,
        media_type: message.media_type || null,
        media_name: message.media_name || null,
        status: message.status || 'delivered',
        created_at: message.created_at,
        encryption_duration_ms: message.encryption_duration_ms || 0
      };
      if (message.reply_to) {
        dbPayload.reply_to = message.reply_to;
      }

      const { error } = await client.from('messages').insert(dbPayload);
      if (error) {
        delete dbPayload.reply_to;
        delete dbPayload.encryption_duration_ms;
        await client.from('messages').insert(dbPayload);
      }
    } catch (err) {
      console.warn('Supabase message insert fallback:', err);
    }
  }
}

export async function markMessagesAsReadService(conversationId: string, readerUsername: string): Promise<void> {
  const current = loadStoredMessages(conversationId);
  let changed = false;
  const updated = current.map((m) => {
    if (m.sender_username !== readerUsername && m.status !== 'read') {
      changed = true;
      return { ...m, status: 'read' as const };
    }
    return m;
  });

  if (changed) {
    saveStoredMessages(conversationId, updated);
    const client = getSupabaseClient();
    if (client) {
      const roomChannel = getOrCreateChatChannel(conversationId);
      if (roomChannel) {
        roomChannel.send({
          type: 'broadcast',
          event: 'mark_read',
          payload: { conversation_id: conversationId, readerUsername }
        });
      }

      try {
        await client
          .from('messages')
          .update({ status: 'read' })
          .eq('conversation_id', conversationId)
          .neq('sender_username', readerUsername);
      } catch (err) {
        console.warn('Supabase mark read error:', err);
      }
    }
  }
}

export async function editMessageService(
  conversationId: string,
  messageId: string,
  newContent: string,
  decryptedText?: string
): Promise<void> {
  const current = loadStoredMessages(conversationId);
  const updated = current.map((m) => {
    if (m.id === messageId) {
      return {
        ...m,
        content: newContent,
        decrypted_text: decryptedText !== undefined ? decryptedText : m.decrypted_text,
        is_edited: true,
        updated_at: new Date().toISOString()
      };
    }
    return m;
  });
  saveStoredMessages(conversationId, updated);

  // Broadcast window event for local instant reactivity
  window.dispatchEvent(
    new CustomEvent('c4e_message_broadcast', {
      detail: {
        action: 'edit_msg',
        conversation_id: conversationId,
        messageId,
        content: newContent,
        decrypted_text: decryptedText
      }
    })
  );

  const client = getSupabaseClient();
  if (client) {
    const roomChannel = getOrCreateChatChannel(conversationId);
    if (roomChannel) {
      roomChannel.send({
        type: 'broadcast',
        event: 'edit_msg',
        payload: { conversation_id: conversationId, messageId, content: newContent, decrypted_text: decryptedText }
      });
    }

    try {
      await client
        .from('messages')
        .update({
          content: newContent,
          updated_at: new Date().toISOString()
        })
        .eq('id', messageId);
    } catch (err) {
      console.warn('Supabase message edit error:', err);
    }
  }
}

export async function deleteMessageService(
  conversationId: string,
  messageId: string
): Promise<{ success: boolean; error?: string }> {
  const current = loadStoredMessages(conversationId);
  const updated = current.filter((m) => m.id !== messageId);
  saveStoredMessages(conversationId, updated);

  // Broadcast window event for local instant reactivity
  window.dispatchEvent(
    new CustomEvent('c4e_message_broadcast', {
      detail: {
        action: 'delete_msg',
        conversation_id: conversationId,
        messageId
      }
    })
  );

  const client = getSupabaseClient();
  if (client) {
    const roomChannel = getOrCreateChatChannel(conversationId);
    if (roomChannel) {
      roomChannel.send({
        type: 'broadcast',
        event: 'delete_msg',
        payload: { conversation_id: conversationId, messageId }
      });
    }

    /*
     * SONUÇ OKUNUYOR.
     *
     * supabase-js veritabanı hatasında FIRLATMAZ, `{ error }` DÖNDÜRÜR — bu try/catch
     * hiçbir zaman devreye girmiyordu. RLS silmeyi reddettiğinde (başkasının mesajı)
     * mesaj ekrandan kayboluyor, sayfa yenilenince geri geliyordu ve kimse nedenini
     * görmüyordu. Artık çağıran taraf başarısızlığı öğreniyor.
     */
    const { error } = await client.from('messages').delete().eq('id', messageId);
    if (error) {
      // Yerel kopya geri alınıyor: aksi hâlde ekran ile veritabanı ayrışır.
      saveStoredMessages(conversationId, current);
      return { success: false, error: error.message };
    }
  }

  return { success: true };
}

/**
 * SOHBETİ SİL.
 *
 * Yapılan iş iki parçalı, çünkü yetki iki parçalı:
 *   1. KENDİ mesajlarınız `messages` tablosundan gerçekten siliniyor. RLS yalnızca buna
 *      izin veriyor (`messages_delete_sender`) ve doğrusu da bu — kimse karşısındakinin
 *      yazdıklarını silememeli.
 *   2. Sohbetin tamamı SİZİN tarafınızda tarih işaretiyle kapanıyor; karşı tarafın
 *      kopyası duruyor ama sizin listenizden ve ekranınızdan çıkıyor.
 *
 * Sonrasında gelen YENİ bir mesaj sohbeti geri getiriyor.
 */
export async function clearConversationService(
  conversationId: string,
  currentUsername: string
): Promise<{ success: boolean; removed: number; error?: string }> {
  const me = (currentUsername || '').toLowerCase().trim();
  if (!conversationId) return { success: false, removed: 0, error: 'sohbet kimliği yok' };

  const local = loadStoredMessages(conversationId);
  const mine = local.filter((m) => (m.sender_username || '').toLowerCase().trim() === me);

  markConversationCleared(conversationId);
  saveStoredMessages(conversationId, []);

  try {
    window.dispatchEvent(
      new CustomEvent('c4e_message_broadcast', {
        detail: { action: 'clear_conversation', conversation_id: conversationId }
      })
    );
  } catch {}

  const client = getSupabaseClient();
  if (!client) return { success: true, removed: mine.length };

  const { error } = await client
    .from('messages')
    .delete()
    .eq('conversation_id', conversationId)
    .ilike('sender_username', me);

  if (error) {
    /*
     * İşaret DURUYOR: kullanıcı sohbeti kendi tarafında silmek istedi ve o isteğin
     * yerine getirilmesi sunucudaki satırların silinmesine bağlı değil. Ama sonucu
     * yine de bildiriyoruz, çünkü "karşı tarafta da silindi" demek yanlış olur.
     */
    return { success: false, removed: 0, error: error.message };
  }

  return { success: true, removed: mine.length };
}

// -------------------------------------------------------------
// GROUPS ENGINE
// -------------------------------------------------------------

export function loadDeletedGroupIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DELETED_GROUPS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch {}
  return new Set();
}

export function saveDeletedGroupId(groupId: string): void {
  try {
    const set = loadDeletedGroupIds();
    set.add(groupId);
    localStorage.setItem(STORAGE_KEYS.DELETED_GROUPS, JSON.stringify(Array.from(set)));
  } catch {}
}

export function loadStoredGroups(): ChatGroup[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.GROUPS);
    const deletedIds = loadDeletedGroupIds();
    if (raw) {
      const parsed: ChatGroup[] = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((g) => g && g.id && !deletedIds.has(g.id));
      }
    }
  } catch {}
  return [];
}

export function saveStoredGroups(groups: ChatGroup[]): void {
  try {
    const deletedIds = loadDeletedGroupIds();
    const clean = (groups || []).filter((g) => g && g.id && !deletedIds.has(g.id));
    localStorage.setItem(STORAGE_KEYS.GROUPS, JSON.stringify(clean));
  } catch {}
}

export function subscribeToGroupsService(
  username: string,
  onUpdate: (groups: ChatGroup[]) => void
): () => void {
  const client = getSupabaseClient();
  const local = loadStoredGroups();
  onUpdate(local);

  const handleGroupDeleted = (e: Event) => {
    const customEvent = e as CustomEvent<{ groupId?: string }>;
    if (customEvent.detail?.groupId) {
      onUpdate(loadStoredGroups());
    }
  };
  window.addEventListener('c4e_group_deleted', handleGroupDeleted);

  if (!client) {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEYS.GROUPS || e.key === STORAGE_KEYS.DELETED_GROUPS) {
        onUpdate(loadStoredGroups());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('c4e_group_deleted', handleGroupDeleted);
    };
  }

  client
    .from('groups')
    .select('*')
    .then(
      ({ data, error }) => {
        if (!error && Array.isArray(data)) {
          const clean = (data as ChatGroup[]).filter((g) => g && g.id);
          saveStoredGroups(clean);
          onUpdate(clean);
        } else {
          onUpdate(loadStoredGroups());
        }
      },
      () => {}
    );

  const channel = client
    .channel('public:groups')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, async () => {
      const { data } = await client.from('groups').select('*');
      if (data) {
        const deletedIds = loadDeletedGroupIds();
        const clean = (data as ChatGroup[]).filter((g) => g && g.id && !deletedIds.has(g.id));
        saveStoredGroups(clean);
        onUpdate(clean);
      }
    })
    .subscribe();

  return () => {
    window.removeEventListener('c4e_group_deleted', handleGroupDeleted);
    client.removeChannel(channel);
  };
}

export async function createGroupService(group: ChatGroup): Promise<void> {
  const current = loadStoredGroups();
  const updated = [group, ...current.filter((g) => g.id !== group.id)];
  saveStoredGroups(updated);

  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('groups').upsert({
        id: group.id,
        name: sanitizeText(group.name, 60),
        avatar_url: group.avatar_url,
        description: group.description ? sanitizeText(group.description, 250) : null,
        creator_id: group.creator_id,
        creator_username: group.creator_username,
        admins: group.admins,
        members: group.members,
        last_message: group.last_message || null,
        created_at: group.created_at,
        updated_at: group.updated_at
      });
    } catch (err) {
      console.warn('Supabase create group error:', err);
    }
  }
}

export async function updateGroupService(groupId: string, updateData: Partial<ChatGroup>): Promise<void> {
  const current = loadStoredGroups();
  const updated = current.map((g) => (g.id === groupId ? { ...g, ...updateData, updated_at: new Date().toISOString() } : g));
  saveStoredGroups(updated);

  const client = getSupabaseClient();
  if (client) {
    try {
      await client
        .from('groups')
        .update({ ...updateData, updated_at: new Date().toISOString() })
        .eq('id', groupId);
    } catch (err) {
      console.warn('Supabase update group error:', err);
    }
  }
}

export async function deleteGroupService(groupId: string): Promise<void> {
  // 1. Tombstone tracking
  saveDeletedGroupId(groupId);

  // 2. Local cache cleanup
  const current = loadStoredGroups();
  const updated = current.filter((g) => g.id !== groupId);
  saveStoredGroups(updated);

  // 3. Remove cached messages
  try {
    localStorage.removeItem(`c4e_msgs_${groupId}`);
  } catch {}

  // 4. Dispatch event for instant UI update
  try {
    window.dispatchEvent(new CustomEvent('c4e_group_deleted', { detail: { groupId } }));
  } catch {}

  // 5. Database deletion
  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('groups').delete().eq('id', groupId);
      await client.from('group_invites').delete().eq('group_id', groupId);
      await client.from('messages').delete().eq('conversation_id', groupId);
    } catch (err) {
      console.warn('Supabase delete group error:', err);
    }
  }
}

export async function leaveGroupService(groupId: string, username: string): Promise<void> {
  const current = loadStoredGroups();
  const group = current.find((g) => g.id === groupId);
  if (!group) return;

  const cleanUser = username.toLowerCase();
  const updatedMembers = group.members.filter((m) => m.username.toLowerCase() !== cleanUser);
  const updatedAdmins = group.admins.filter((a) => a.toLowerCase() !== cleanUser);

  if (updatedMembers.length === 0) {
    // If no members remain, delete the entire group
    await deleteGroupService(groupId);
    return;
  }

  // If the leaving user was the sole admin, elevate the oldest remaining member
  let finalAdmins = [...updatedAdmins];
  if (finalAdmins.length === 0 && updatedMembers.length > 0) {
    finalAdmins.push(updatedMembers[0].username);
    updatedMembers[0].role = 'admin';
  }

  await updateGroupService(groupId, {
    members: updatedMembers,
    admins: finalAdmins
  });
}

// -------------------------------------------------------------
// GROUP INVITES
// -------------------------------------------------------------

export function loadStoredGroupInvites(): GroupInvite[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.GROUP_INVITES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function saveStoredGroupInvites(invites: GroupInvite[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.GROUP_INVITES, JSON.stringify(invites));
  } catch {}
}

export function subscribeToGroupInvitesService(
  username: string,
  onUpdate: (invites: GroupInvite[]) => void
): () => void {
  const cleanUsername = username.toLowerCase();
  const client = getSupabaseClient();
  const local = loadStoredGroupInvites().filter((i) => i.target_username.toLowerCase() === cleanUsername);
  onUpdate(local);

  if (!client) {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEYS.GROUP_INVITES) {
        onUpdate(loadStoredGroupInvites().filter((i) => i.target_username.toLowerCase() === cleanUsername));
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }

  client
    .from('group_invites')
    .select('*')
    .eq('target_username', username)
    .eq('status', 'pending')
    .then(
      ({ data, error }) => {
        if (!error && data) {
          saveStoredGroupInvites(data as GroupInvite[]);
          onUpdate(data as GroupInvite[]);
        }
      },
      () => {}
    );

  const channel = client
    .channel(`invites:${username}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'group_invites',
        filter: `target_username=eq.${username}`
      },
      async () => {
        const { data } = await client
          .from('group_invites')
          .select('*')
          .eq('target_username', username)
          .eq('status', 'pending');
        if (data) {
          saveStoredGroupInvites(data as GroupInvite[]);
          onUpdate(data as GroupInvite[]);
        }
      }
    )
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}

export async function sendGroupInviteService(invite: GroupInvite): Promise<boolean> {
  const current = loadStoredGroupInvites();
  const updated = [invite, ...current.filter((i) => i.id !== invite.id)];
  saveStoredGroupInvites(updated);

  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('group_invites').upsert({
        id: invite.id,
        group_id: invite.group_id,
        group_name: invite.group_name,
        group_avatar: invite.group_avatar,
        group_description: invite.group_description || null,
        invited_by_username: invite.invited_by_username,
        invited_by_name: invite.invited_by_name,
        invited_by_avatar: invite.invited_by_avatar,
        target_username: invite.target_username,
        target_user_id: invite.target_user_id || null,
        status: invite.status || 'pending',
        created_at: invite.created_at
      });
      return true;
    } catch (err) {
      console.warn('Supabase send group invite error:', err);
      return true;
    }
  }
  return true;
}

export async function respondToGroupInviteService(
  inviteId: string,
  status: 'accepted' | 'declined',
  currentUser: UserProfile
): Promise<void> {
  const invites = loadStoredGroupInvites();
  const targetInvite = invites.find((i) => i.id === inviteId);
  const updatedInvites = invites.map((i) => (i.id === inviteId ? { ...i, status } : i));
  saveStoredGroupInvites(updatedInvites);

  if (status === 'accepted' && targetInvite) {
    // Add user to the group
    const groups = loadStoredGroups();
    const targetGroup = groups.find((g) => g.id === targetInvite.group_id);
    if (targetGroup) {
      const isAlreadyMember = targetGroup.members.some((m) => m.username.toLowerCase() === currentUser.username.toLowerCase());
      if (!isAlreadyMember) {
        const newMember: GroupMember = {
          id: currentUser.id || `mem_${Date.now()}`,
          username: currentUser.username,
          display_name: currentUser.display_name,
          avatar_url: currentUser.avatar_url,
          role: 'member',
          joined_at: new Date().toISOString()
        };
        const updatedMembers = [...targetGroup.members, newMember];
        await updateGroupService(targetGroup.id, { members: updatedMembers });
      }
    }
  }

  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('group_invites').update({ status }).eq('id', inviteId);
    } catch (err) {
      console.warn('Supabase respond invite error:', err);
    }
  }
}

export async function updateUserPresence(userId: string, isOnline: boolean): Promise<void> {
  const client = getSupabaseClient();
  if (client && userId) {
    try {
      await client.from('profiles').update({
        is_online: isOnline,
        last_seen_at: new Date().toISOString()
      }).eq('id', userId);
    } catch {}
  }
}

// -------------------------------------------------------------
// DYNAMIC CATEGORIES PERSISTENCE & DISCOVERY
// -------------------------------------------------------------

export function loadStoredCategories(): PostCategory[] {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.CUSTOM_CATEGORIES);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {}
  return INITIAL_CATEGORIES;
}

export function saveStoredCategories(categories: PostCategory[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.CUSTOM_CATEGORIES, JSON.stringify(categories));
  } catch {}
}

export function getPlatformCategories(posts: Post[] = []): PostCategory[] {
  const stored = loadStoredCategories();
  const categoryMap = new Map<string, PostCategory>();

  // 1. Add stored categories
  stored.forEach((cat) => {
    categoryMap.set(cat.id.toLowerCase(), cat);
  });

  // 2. Discover custom categories created on posts
  posts.forEach((p) => {
    if (p.category && p.category !== 'all') {
      const catId = p.category.toLowerCase().trim();
      if (!categoryMap.has(catId)) {
        categoryMap.set(catId, {
          id: catId,
          name_tr: p.category_name || p.category,
          name_en: p.category_name || p.category,
          icon: 'Tag',
          color: '#3b82f6'
        });
      }
    }
  });

  return Array.from(categoryMap.values());
}

export function createOrAddCategory(name: string): PostCategory {
  const cleanName = sanitizeText(name, 40).trim();
  const catId = cleanName.toLowerCase().replace(/[^a-z0-9_]/g, '_').substring(0, 30) || `cat_${Date.now()}`;
  
  const current = loadStoredCategories();
  const existing = current.find((c) => c.id === catId || c.name_tr.toLowerCase() === cleanName.toLowerCase());
  if (existing) return existing;

  const newCat: PostCategory = {
    id: catId,
    name_tr: cleanName,
    name_en: cleanName,
    icon: 'Tag',
    color: '#3b82f6'
  };

  const updated = [...current, newCat];
  saveStoredCategories(updated);
  return newCat;
}

// -------------------------------------------------------------
// SYSTEM ERROR REPORTS (FOR WEBHOOKS, APIS, UI RUNTIME & USER REPORTS)
// -------------------------------------------------------------

export function loadStoredSystemErrorReports(): SystemErrorReport[] {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.SYSTEM_ERROR_REPORTS);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function saveStoredSystemErrorReports(reports: SystemErrorReport[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SYSTEM_ERROR_REPORTS, JSON.stringify(reports));
  } catch {}
}

export async function reportSystemErrorInSupabase(
  reportData: Omit<SystemErrorReport, 'id' | 'created_at' | 'status'> & { id?: string }
): Promise<{ success: boolean; id: string; error?: string }> {
  const id = reportData.id || `err_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const fullReport: SystemErrorReport = {
    id,
    error_type: reportData.error_type || 'general_issue',
    location: sanitizeText(reportData.location, 200) || 'Bilinmeyen Konum',
    description: sanitizeText(reportData.description, 2000) || 'Açıklama belirtilmedi.',
    logs: typeof reportData.logs === 'string' ? reportData.logs : JSON.stringify(reportData.logs, null, 2),
    reporter_username: sanitizeText(reportData.reporter_username, 60) || 'anonim',
    reporter_display_name: sanitizeText(reportData.reporter_display_name, 60) || 'Kullanıcı',
    reporter_avatar: reportData.reporter_avatar,
    status: 'pending',
    created_at: new Date().toISOString()
  };

  // 1. Save to local cache
  const local = loadStoredSystemErrorReports();
  const updatedLocal = [fullReport, ...local.filter((r) => r.id !== id)];
  saveStoredSystemErrorReports(updatedLocal);

  // 2. Dispatch local broadcast
  try {
    window.dispatchEvent(new CustomEvent('c4e_system_error_broadcast', { detail: { report: fullReport } }));
  } catch {}

  // 3. Send Supabase broadcast
  const client = getSupabaseClient();
  if (client) {
    try {
      client.channel('public:system_error_reports').send({
        type: 'broadcast',
        event: 'new_error_report',
        payload: fullReport
      });
    } catch {}
  }

  // 4. Resilient upsert to Supabase
  const payload: Record<string, any> = {
    id: fullReport.id,
    error_type: fullReport.error_type,
    location: fullReport.location,
    description: fullReport.description,
    logs: fullReport.logs,
    reporter_username: fullReport.reporter_username,
    reporter_display_name: fullReport.reporter_display_name,
    reporter_avatar: fullReport.reporter_avatar,
    status: fullReport.status,
    created_at: fullReport.created_at
  };

  /*
   * GERÇEK SONUCU DÖNDÜR.
   *
   * Burada `success: true` SABİT yazılıydı. `resilientSupabaseUpsert` yazmanın başarısız
   * olduğunu düzgünce bildiriyordu ama o bilgi burada atılıyordu; çağıran taraf da sonucu
   * hiç okumadığı için kullanıcı her durumda "Hata Bildirimi İletildi!" ekranını görüyordu.
   * Yani bildirim admin paneline hiç ulaşmasa bile iletildi deniyordu.
   *
   * Kayıt yerel önbelleğe HER HÂLÜKÂRDA yazıldı (yukarıda), o yüzden `success: false`
   * "kayıp" demek değil: "sunucuya ulaşmadı" demek. Arayüz bu ikisini ayırt edip
   * kullanıcıya doğrusunu söyleyebilsin diye ayrım burada korunuyor.
   */
  const result = await resilientSupabaseInsert('system_error_reports', payload);
  return { success: result.success, id, error: result.error };
}

export async function getSystemErrorReportsFromSupabase(): Promise<SystemErrorReport[]> {
  const client = getSupabaseClient();
  const local = loadStoredSystemErrorReports();
  const map = new Map<string, SystemErrorReport>();

  if (client) {
    try {
      const { data, error } = await client
        .from('system_error_reports')
        .select('*')
        .order('created_at', { ascending: false });

      if (data && !error && Array.isArray(data)) {
        data.forEach((item: any) => {
          if (item && item.id) {
            map.set(item.id, item as SystemErrorReport);
          }
        });
      }
    } catch (err) {
      console.warn('Supabase get error reports error:', err);
    }
  }

  // Merge recent local reports (< 10 mins)
  const now = Date.now();
  local.forEach((r) => {
    if (r && r.id && !map.has(r.id)) {
      const t = new Date(r.created_at || '').getTime();
      if (!isNaN(t) && now - t < 10 * 60 * 1000) {
        map.set(r.id, r);
      }
    }
  });

  const merged = Array.from(map.values()).sort(
    (a, b) => new Date(b.created_at || '').getTime() - new Date(a.created_at || '').getTime()
  );

  saveStoredSystemErrorReports(merged);
  return merged;
}

export function subscribeToSystemErrorReports(onUpdate: (reports: SystemErrorReport[]) => void): () => void {
  const client = getSupabaseClient();

  const refreshAndNotify = async () => {
    const list = await getSystemErrorReportsFromSupabase();
    onUpdate(list);
  };

  // 1. Initial Load
  onUpdate(loadStoredSystemErrorReports());
  refreshAndNotify();

  // 2. Window event listener
  const handleLocalBroadcast = (e: any) => {
    if (e.detail?.report) {
      const rep = e.detail.report as SystemErrorReport;
      const current = loadStoredSystemErrorReports();
      const updated = [rep, ...current.filter((r) => r.id !== rep.id)];
      saveStoredSystemErrorReports(updated);
      onUpdate(updated);
    } else if (e.detail?.deletedId) {
      const current = loadStoredSystemErrorReports().filter((r) => r.id !== e.detail.deletedId);
      saveStoredSystemErrorReports(current);
      onUpdate(current);
    }
  };
  window.addEventListener('c4e_system_error_broadcast', handleLocalBroadcast);

  // 3. Multi-tab storage event
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEYS.SYSTEM_ERROR_REPORTS) {
      onUpdate(loadStoredSystemErrorReports());
    }
  };
  window.addEventListener('storage', handleStorage);

  if (!client) {
    return () => {
      window.removeEventListener('c4e_system_error_broadcast', handleLocalBroadcast);
      window.removeEventListener('storage', handleStorage);
    };
  }

  // 4. Supabase Realtime channel
  const channel = client
    .channel('public:system_error_reports')
    .on('broadcast', { event: 'new_error_report' }, ({ payload }) => {
      if (payload?.id) {
        const item = payload as SystemErrorReport;
        const current = loadStoredSystemErrorReports();
        const updated = [item, ...current.filter((r) => r.id !== item.id)];
        saveStoredSystemErrorReports(updated);
        onUpdate(updated);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'system_error_reports' }, async () => {
      refreshAndNotify();
    })
    .subscribe();

  // 5. Active background polling
  const pollInterval = setInterval(() => {
    refreshAndNotify();
  }, 4000);

  return () => {
    clearInterval(pollInterval);
    window.removeEventListener('c4e_system_error_broadcast', handleLocalBroadcast);
    window.removeEventListener('storage', handleStorage);
    client.removeChannel(channel);
  };
}

export async function deleteSystemErrorReportInSupabase(reportId: string): Promise<void> {
  // 1. Remove from local
  const current = loadStoredSystemErrorReports();
  const updated = current.filter((r) => r.id !== reportId);
  saveStoredSystemErrorReports(updated);

  try {
    window.dispatchEvent(new CustomEvent('c4e_system_error_broadcast', { detail: { deletedId: reportId } }));
  } catch {}

  // 2. Delete from Supabase
  const client = getSupabaseClient();
  const config = getSupabaseConfig();

  if (client) {
    try {
      await client.from('system_error_reports').delete().eq('id', reportId);
    } catch (err) {
      console.warn('Supabase delete error report exception:', err);
    }
  }

  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      fetch(`${cleanUrl}/rest/v1/system_error_reports?id=eq.${encodeURIComponent(reportId)}`, {
        method: 'DELETE',
        headers: await supabaseRestHeaders({ Prefer: 'return=minimal' })
      }).catch(() => {});
    } catch {}
  }
}

// -------------------------------------------------------------
// POST REPORTS (REPORT A POST FOR VIOLATION / SPAM / AD / HATE)
// -------------------------------------------------------------

export function loadStoredPostReports(): PostReport[] {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.POST_REPORTS);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function saveStoredPostReports(reports: PostReport[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.POST_REPORTS, JSON.stringify(reports));
  } catch {}
}

export async function reportPostInSupabase(
  reportData: Omit<PostReport, 'id' | 'created_at' | 'status'> & { id?: string }
): Promise<{ success: boolean; id: string; error?: string }> {
  const id = reportData.id || `prep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const fullReport: PostReport = {
    id,
    post_id: reportData.post_id,
    post_author_username: reportData.post_author_username,
    post_content: sanitizeText(reportData.post_content, 1000),
    reporter_username: sanitizeText(reportData.reporter_username, 60),
    reporter_display_name: sanitizeText(reportData.reporter_display_name || '', 60),
    reason: reportData.reason || 'other',
    reason_label: reportData.reason_label || 'Şikayet / İhlal',
    details: sanitizeText(reportData.details || '', 1000),
    status: 'pending',
    created_at: new Date().toISOString()
  };

  const local = loadStoredPostReports();
  const updatedLocal = [fullReport, ...local.filter((r) => r.id !== id)];
  saveStoredPostReports(updatedLocal);

  try {
    window.dispatchEvent(new CustomEvent('c4e_post_report_broadcast', { detail: { report: fullReport } }));
  } catch {}

  const client = getSupabaseClient();
  if (client) {
    try {
      client.channel('public:post_reports').send({
        type: 'broadcast',
        event: 'new_post_report',
        payload: fullReport
      });
    } catch {}
  }

  const payload: Record<string, any> = {
    id: fullReport.id,
    post_id: fullReport.post_id,
    post_author_username: fullReport.post_author_username,
    post_content: fullReport.post_content,
    reporter_username: fullReport.reporter_username,
    reporter_display_name: fullReport.reporter_display_name,
    reason: fullReport.reason,
    reason_label: fullReport.reason_label,
    details: fullReport.details,
    status: fullReport.status,
    created_at: fullReport.created_at
  };

  /*
   * `success: true` burada da SABİT yazılıydı — `reportSystemErrorInSupabase` ile birebir
   * aynı hata. Şikâyet moderasyon tablosuna hiç ulaşmasa bile kullanıcıya "iletildi"
   * deniyordu. Gerçek sonuç dönüyor; yerel kopya yine her hâlükârda saklanıyor.
   */
  /*
   * UPSERT DEĞİL, INSERT. Upsert `ON CONFLICT DO UPDATE`'e çevriliyor ve UPDATE yetkisi
   * istiyor; `post_reports` üzerinde UPDATE yalnızca yöneticide. Şikâyet eden üye bu
   * yüzden RLS'e takılıyor, kayıt moderasyona hiç ulaşmıyordu.
   */
  const result = await resilientSupabaseInsert('post_reports', payload);
  return { success: result.success, id, error: result.error };
}

export async function getPostReportsFromSupabase(): Promise<PostReport[]> {
  const client = getSupabaseClient();
  const local = loadStoredPostReports();
  const map = new Map<string, PostReport>();

  if (client) {
    try {
      const { data, error } = await client
        .from('post_reports')
        .select('*')
        .order('created_at', { ascending: false });

      if (data && !error && Array.isArray(data)) {
        data.forEach((item: any) => {
          if (item && item.id) {
            map.set(item.id, item as PostReport);
          }
        });
      }
    } catch (err) {
      console.warn('Supabase get post reports error:', err);
    }
  }

  // Merge recent local reports (< 10 mins)
  const now = Date.now();
  local.forEach((r) => {
    if (r && r.id && !map.has(r.id)) {
      const t = new Date(r.created_at || '').getTime();
      if (!isNaN(t) && now - t < 10 * 60 * 1000) {
        map.set(r.id, r);
      }
    }
  });

  const merged = Array.from(map.values()).sort(
    (a, b) => new Date(b.created_at || '').getTime() - new Date(a.created_at || '').getTime()
  );

  saveStoredPostReports(merged);
  return merged;
}

export function subscribeToPostReports(onUpdate: (reports: PostReport[]) => void): () => void {
  const client = getSupabaseClient();

  const refreshAndNotify = async () => {
    const list = await getPostReportsFromSupabase();
    onUpdate(list);
  };

  // 1. Initial Load
  onUpdate(loadStoredPostReports());
  refreshAndNotify();

  // 2. Window event listener
  const handleLocalBroadcast = (e: any) => {
    if (e.detail?.report) {
      const rep = e.detail.report as PostReport;
      const current = loadStoredPostReports();
      const updated = [rep, ...current.filter((r) => r.id !== rep.id)];
      saveStoredPostReports(updated);
      onUpdate(updated);
    } else if (e.detail?.deletedId) {
      const current = loadStoredPostReports().filter((r) => r.id !== e.detail.deletedId);
      saveStoredPostReports(current);
      onUpdate(current);
    }
  };
  window.addEventListener('c4e_post_report_broadcast', handleLocalBroadcast);

  // 3. Multi-tab storage event
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEYS.POST_REPORTS) {
      onUpdate(loadStoredPostReports());
    }
  };
  window.addEventListener('storage', handleStorage);

  if (!client) {
    return () => {
      window.removeEventListener('c4e_post_report_broadcast', handleLocalBroadcast);
      window.removeEventListener('storage', handleStorage);
    };
  }

  // 4. Supabase Realtime channel
  const channel = client
    .channel('public:post_reports')
    .on('broadcast', { event: 'new_post_report' }, ({ payload }) => {
      if (payload?.id) {
        const item = payload as PostReport;
        const current = loadStoredPostReports();
        const updated = [item, ...current.filter((r) => r.id !== item.id)];
        saveStoredPostReports(updated);
        onUpdate(updated);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'post_reports' }, async () => {
      refreshAndNotify();
    })
    .subscribe();

  // 5. Active background polling
  const pollInterval = setInterval(() => {
    refreshAndNotify();
  }, 4000);

  return () => {
    clearInterval(pollInterval);
    window.removeEventListener('c4e_post_report_broadcast', handleLocalBroadcast);
    window.removeEventListener('storage', handleStorage);
    client.removeChannel(channel);
  };
}

export async function deletePostReportInSupabase(reportId: string): Promise<void> {
  const current = loadStoredPostReports();
  const updated = current.filter((r) => r.id !== reportId);
  saveStoredPostReports(updated);

  try {
    window.dispatchEvent(new CustomEvent('c4e_post_report_broadcast', { detail: { deletedId: reportId } }));
  } catch {}

  const client = getSupabaseClient();
  const config = getSupabaseConfig();

  if (client) {
    try {
      await client.from('post_reports').delete().eq('id', reportId);
    } catch (err) {
      console.warn('Supabase delete post report error:', err);
    }
  }

  if (config.url && config.anonKey) {
    try {
      const cleanUrl = config.url.replace(/\/+$/, '');
      fetch(`${cleanUrl}/rest/v1/post_reports?id=eq.${encodeURIComponent(reportId)}`, {
        method: 'DELETE',
        headers: await supabaseRestHeaders({ Prefer: 'return=minimal' })
      }).catch(() => {});
    } catch {}
  }
}

// -------------------------------------------------------------
// BYNOGAME DONATION & SPARK SUPPORTER MANAGEMENT
// -------------------------------------------------------------

export interface ByNoGameDonationClaim {
  id: string;
  username: string;
  amount: string;
  currency?: string;
  message?: string;
  reference_code?: string;
  status: 'pending' | 'verified' | 'rejected';
  created_at: string;
  verified_at?: string;
  verified_by?: string;
}

export function loadStoredDonations(): ByNoGameDonationClaim[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DONATIONS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function saveStoredDonations(donations: ByNoGameDonationClaim[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.DONATIONS, JSON.stringify(donations));
  } catch {}
}

export async function submitDonationClaim(claimData: {
  username: string;
  amount: string;
  currency?: string;
  message?: string;
  reference_code?: string;
}): Promise<{ success: boolean; claim: ByNoGameDonationClaim; message: string }> {
  const cleanUsername = (claimData.username || '').replace(/^@/, '').trim();
  const current = loadStoredDonations();

  const newClaim: ByNoGameDonationClaim = {
    id: 'bng_claim_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    username: cleanUsername,
    amount: claimData.amount || 'Destek',
    currency: claimData.currency || 'TL',
    message: claimData.message || '',
    reference_code: (claimData.reference_code || '').trim(),
    status: 'pending',
    created_at: new Date().toISOString()
  };

  current.unshift(newClaim);
  saveStoredDonations(current);

  // Dispatch broadcast event for realtime UI sync
  try {
    window.dispatchEvent(new CustomEvent('c4e_donation_claim_broadcast', { detail: newClaim }));
  } catch {}

  // Notify the backend ledger (authenticated; the server records the claim as UNVERIFIED
  // and only an administrator can approve it).
  apiFetch('/api/bynogame/claim-donation', {
    method: 'POST',
    json: {
      username: cleanUsername,
      amount: newClaim.amount,
      message: newClaim.message,
      reference_code: newClaim.reference_code
    }
  }).catch(() => {});

  return {
    success: true,
    claim: newClaim,
    message: 'Bağış bildiriminiz başarıyla iletildi! İncelendikten sonra Spark Destekçi rozetiniz profilinize tanımlanacaktır.'
  };
}

/**
 * Requests the Spark supporter perks for a user.
 *
 * SECURITY: the client cannot grant perks by itself any more. The backend checks the
 * donation ledger (or administrator privileges) and writes the protected `supporter_tier`
 * column with the service role key; the browser only reflects the result.
 */
export async function grantSparkPerksToUser(username: string): Promise<{ success: boolean; message?: string }> {
  const cleanUsername = (username || '').replace(/^@/, '').trim().toLowerCase();
  if (!cleanUsername) {
    return { success: false, message: 'Kullanıcı adı gereklidir.' };
  }

  const response = await apiFetchJson<{ success?: boolean; message?: string }>('/api/bynogame/claim-perks', {
    method: 'POST',
    json: { username: cleanUsername }
  });

  if (!response.ok || !response.data?.success) {
    return {
      success: false,
      message:
        response.data?.message ||
        'Spark ayrıcalıkları doğrulanamadı. Bağışınız yönetici tarafından onaylandıktan sonra otomatik olarak tanımlanacaktır.'
    };
  }

  // Reflect the verified tier in the local caches so the UI updates immediately.
  const local = loadStoredProfile();
  if (local && (local.username || '').toLowerCase() === cleanUsername) {
    const updatedLocal: UserProfile = {
      ...local,
      supporter_tier: 'spark',
      custom_fields: { ...(local.custom_fields || {}), supporter_tier: 'spark' }
    };
    saveStoredProfile(normalizeProfile(updatedLocal));
  }

  const cachedUsers = loadStoredAllUsers();
  const index = cachedUsers.findIndex((u) => (u.username || '').toLowerCase() === cleanUsername);
  if (index !== -1) {
    cachedUsers[index] = normalizeProfile({ ...cachedUsers[index], supporter_tier: 'spark' });
    saveStoredAllUsers(cachedUsers);
  }

  return {
    success: true,
    message: response.data.message || `@${cleanUsername} kullanıcısına Spark Destekçi ayrıcalıkları tanımlandı!`
  };
}

export async function verifyAndApproveDonation(
  claimId: string,
  adminUsername: string
): Promise<{ success: boolean; message?: string }> {
  const current = loadStoredDonations();
  const claim = current.find((c) => c.id === claimId);
  if (!claim) {
    return { success: false, message: 'Bağış kaydı bulunamadı' };
  }

  claim.status = 'verified';
  claim.verified_at = new Date().toISOString();
  claim.verified_by = adminUsername;
  saveStoredDonations(current);

  // Grant the perks to the user
  await grantSparkPerksToUser(claim.username);

  // Broadcast change
  try {
    window.dispatchEvent(new CustomEvent('c4e_donation_claim_broadcast', { detail: claim }));
  } catch {}

  // Sync with the server ledger (administrator-only endpoint).
  apiFetch('/api/bynogame/approve-donation', {
    method: 'POST',
    json: { claimId, username: claim.username, adminUsername }
  }).catch(() => {});

  return { success: true, message: `@${claim.username} kullanıcısının bağışı onaylandı ve Spark rozeti tanımlandı.` };
}

export async function rejectDonationClaim(claimId: string, reason?: string): Promise<boolean> {
  const current = loadStoredDonations();
  const claim = current.find((c) => c.id === claimId);
  if (!claim) return false;

  claim.status = 'rejected';
  saveStoredDonations(current);

  try {
    window.dispatchEvent(new CustomEvent('c4e_donation_claim_broadcast', { detail: claim }));
  } catch {}

  return true;
}

export function subscribeToDonationClaims(
  onUpdate: (claims: ByNoGameDonationClaim[]) => void,
  options: { adminScope?: boolean } = {}
): () => void {
  const adminScope = options.adminScope === true;
  // Initial delivery
  onUpdate(loadStoredDonations());

  // Listen to local broadcasts
  const handleBroadcast = () => {
    onUpdate(loadStoredDonations());
  };

  window.addEventListener('c4e_donation_claim_broadcast', handleBroadcast);

  // Poll the backend ledger. Regular users may only read their own records; the full
  // supporter ledger is administrator-only.
  const pollServer = async () => {
    try {
      const endpoint = adminScope ? '/api/bynogame/donations' : '/api/bynogame/my-donations';
      const res = await apiFetchJson<{ donations?: any[] }>(endpoint);
      if (res.ok) {
        const data = res.data;
        if (data && Array.isArray(data.donations)) {
          const local = loadStoredDonations();
          const map = new Map<string, ByNoGameDonationClaim>();
          local.forEach((c) => map.set(c.id, c));

          data.donations.forEach((d: any) => {
            const id = d.id || `bng_server_${d.username}_${d.timestamp}`;
            if (!map.has(id)) {
              map.set(id, {
                id,
                username: d.username || d.usernameNormalized,
                amount: d.amount ? String(d.amount) : 'Destek',
                currency: d.currency || 'TL',
                message: d.message || '',
                status: d.verified ? 'verified' : 'pending',
                created_at: d.timestamp || new Date().toISOString()
              });
            }
          });

          const merged = Array.from(map.values()).sort(
            (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
          saveStoredDonations(merged);
          onUpdate(merged);
        }
      }
    } catch {}
  };

  pollServer();
  const interval = setInterval(pollServer, 30000);

  return () => {
    window.removeEventListener('c4e_donation_claim_broadcast', handleBroadcast);
    clearInterval(interval);
  };
}



