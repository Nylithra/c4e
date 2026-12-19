import React, { useState, useEffect } from 'react';
import { UserProfile, SystemErrorReport } from '../types';
import { reportSystemErrorInSupabase } from '../services/supabaseClient';
import { AlertCircle, Bug, CheckCircle2, Send, X, Terminal, Sparkles, HelpCircle } from 'lucide-react';

interface ReportErrorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  initialErrorType?: SystemErrorReport['error_type'];
  initialLocation?: string;
  initialDescription?: string;
  initialLogs?: string;
  language: 'tr' | 'en';
}

export const ReportErrorModal: React.FC<ReportErrorModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  initialErrorType = 'general_issue',
  initialLocation = '',
  initialDescription = '',
  initialLogs = '',
  language
}) => {
  const [errorType, setErrorType] = useState<SystemErrorReport['error_type']>(initialErrorType);
  const [location, setLocation] = useState(initialLocation);
  const [description, setDescription] = useState(initialDescription);
  const [logs, setLogs] = useState(initialLogs);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  /*
   * Gönderim başarısız olduğunda kullanıcıya SÖYLENECEK metin. Daha önce böyle bir şey
   * yoktu: `catch` bloğu yalnızca `console.error` yazıyordu, pencere açık kalıyor ve
   * kullanıcı neden bir şey olmadığını anlamıyordu.
   */
  const [failureText, setFailureText] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorType(initialErrorType || 'general_issue');
      setLocation(initialLocation || '');
      setDescription(initialDescription || '');
      setLogs(initialLogs || '');
      setIsSuccess(false);
      setIsSubmitting(false);
      setFailureText(null);
    }
  }, [isOpen, initialErrorType, initialLocation, initialDescription, initialLogs]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim() && !location.trim()) {
      return;
    }

    setIsSubmitting(true);
    setFailureText(null);
    try {
      // Auto-collect technical environment diagnostics if logs are empty
      let finalLogs = logs.trim();
      if (!finalLogs) {
        finalLogs = JSON.stringify(
          {
            userAgent: navigator.userAgent,
            platform: navigator.platform,
            url: window.location.href,
            screen: `${window.innerWidth}x${window.innerHeight}`,
            timestamp: new Date().toISOString()
          },
          null,
          2
        );
      }

      const result = await reportSystemErrorInSupabase({
        error_type: errorType,
        location: location.trim() || 'Genel Platform',
        description: description.trim() || 'Kullanıcı tarafından hata bildirimi.',
        logs: finalLogs,
        reporter_username: currentUser.username || 'anonim',
        reporter_display_name: currentUser.display_name || 'Kullanıcı',
        reporter_avatar: currentUser.avatar_url
      });

      /*
       * SONUCU OKU. Burada sonuç hiç okunmuyordu ve ekran her zaman "İletildi" diyordu.
       * Kayıt yerel önbelleğe her hâlükârda yazılıyor, bu yüzden sunucuya ulaşamama
       * durumu "kayboldu" değil "henüz gitmedi" olarak anlatılıyor — kullanıcıya yalan
       * söylemeden, paniğe de düşürmeden.
       */
      if (!result.success) {
        setFailureText(
          language === 'tr'
            ? `Bildirim sunucuya ulaşmadı${result.error ? ` (${result.error})` : ''}. Kayıt cihazında tutuldu; bağlantı döndüğünde tekrar deneyin.`
            : `The report did not reach the server${result.error ? ` (${result.error})` : ''}. It was kept on this device; try again when you are back online.`
        );
        return;
      }

      setIsSuccess(true);
      setTimeout(() => {
        setIsSuccess(false);
        onClose();
      }, 2000);
    } catch (err) {
      console.error('Hata bildirilirken sorun oluştu:', err);
      setFailureText(
        language === 'tr'
          ? `Bildirim gönderilemedi: ${err instanceof Error ? err.message : String(err)}`
          : `Could not send the report: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="c4e-sheet w-full max-w-lg overflow-hidden space-y-0 text-white">
        {/* Header */}
        <div className="p-5 border-b border-white/[0.07] flex items-center justify-between bg-black/25">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-400">
              <Bug className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">
                {language === 'tr' ? 'Sistem & Webhook Hatası Bildir' : 'Report System or Webhook Issue'}
              </h3>
              <p className="text-[13px] text-zinc-400 font-mono">
                {language === 'tr'
                  ? 'Admin paneline anlık log ve hata kaydı gönderin'
                  : 'Send real-time error log to admin dashboard'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success Banner */}
        {isSuccess ? (
          <div className="p-8 text-center space-y-3">
            <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto animate-bounce">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h4 className="text-base font-bold text-white">
              {language === 'tr' ? 'Hata Bildirimi İletildi!' : 'Error Report Sent!'}
            </h4>
            <p className="text-xs text-zinc-400 leading-relaxed max-w-sm mx-auto">
              {language === 'tr'
                ? 'Hata türü, gerçekleştiği yer, açıklama ve teknik log kaydı admin paneline başarıyla kaydedildi. İlgili hata düzeltildiğinde listeden silinecektir.'
                : 'Error details, location, description and technical logs were safely logged to the admin dashboard.'}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {/* Gönderim başarısızsa sebebi burada duruyor; pencere kapanmıyor ki
                kullanıcı yazdıklarını kaybetmeden tekrar deneyebilsin. */}
            {failureText && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-xs leading-relaxed text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-400" />
                <span className="user-text">{failureText}</span>
              </div>
            )}

            {/* Error Type Selector */}
            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-1.5">
                {language === 'tr' ? 'Hata Türü' : 'Issue Category'}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { id: 'webhook_failure', label: 'Webhook Hatası', icon: '📡' },
                  { id: 'ui_runtime_error', label: 'Arayüz / Ekran', icon: '🖥️' },
                  { id: 'api_error', label: 'API & İstek', icon: '⚡' },
                  { id: 'database_error', label: 'Veritabanı / Supabase', icon: '🗄️' },
                  { id: 'auth_error', label: 'Giriş / Oturum', icon: '🔒' },
                  { id: 'general_issue', label: 'Genel Sorun', icon: '⚠️' }
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setErrorType(item.id as any)}
                    className={`py-2 px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-all cursor-pointer ${
                      errorType === item.id
                        ? 'bg-red-950/40 border-red-500/60 text-red-300 shadow-sm'
                        : 'bg-black/25 border-white/[0.07] text-zinc-400 hover:text-white hover:border-white/[0.16]'
                    }`}
                  >
                    <span className="c4e-glyph">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Error Location */}
            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-1">
                {language === 'tr' ? 'Hatanın Gerçekleştiği Yer' : 'Location of Issue'}{' '}
                <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={
                  language === 'tr'
                    ? 'Örn: Discord Webhook Gönderimi, Keşfet Akışı, Profil Düzenleme...'
                    : 'e.g. Discord Webhook Send, Explore Feed, Profile Editor...'
                }
                required
                className="c4e-input w-full px-3 py-2 text-xs text-white placeholder:text-zinc-600"
              />
            </div>

            {/* Description */}
            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-1">
                {language === 'tr' ? 'Hata Açıklaması / Ne Oldu?' : 'Description of What Happened'}{' '}
                <span className="text-red-400">*</span>
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  language === 'tr'
                    ? 'Hatayı tetikleyen işlem, ekrandaki tepki veya beklenmeyen durum...'
                    : 'Steps to reproduce the error or what went wrong...'
                }
                required
                className="c4e-input w-full p-3 text-xs text-white placeholder:text-zinc-600"
              />
            </div>

            {/* Logs / Technical Details */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-zinc-400" />
                  <span>{language === 'tr' ? 'Log Kaydı / JSON / Hata Çıktısı' : 'Error Logs / Technical Details'}</span>
                </label>
                <span className="text-[12px] font-mono text-zinc-500">
                  {language === 'tr' ? 'Opsiyonel (Otomatik doldurulabilir)' : 'Optional'}
                </span>
              </div>
              <textarea
                rows={3}
                value={logs}
                onChange={(e) => setLogs(e.target.value)}
                placeholder={
                  language === 'tr'
                    ? '{"error": "Webhook returned 404", "status": 404, ...}'
                    : 'Paste error stack or response logs here...'
                }
                className="w-full bg-black/25 border border-white/[0.07] rounded-xl p-2.5 text-[13px] font-mono text-zinc-300 placeholder:text-zinc-700 focus:outline-none focus:border-red-500"
              />
            </div>

            {/* Footer Buttons */}
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-white/[0.07]">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="c4e-ghost px-4 py-2 text-zinc-400 hover:text-white text-xs font-bold cursor-pointer"
              >
                {language === 'tr' ? 'Vazgeç' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !location.trim() || !description.trim()}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-red-600/20 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <span>{language === 'tr' ? 'Gönderiliyor...' : 'Sending...'}</span>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>{language === 'tr' ? 'Hatayı Admin\'e Bildir' : 'Report Error to Admin'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
