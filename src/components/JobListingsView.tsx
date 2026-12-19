import React, { useState, useMemo } from 'react';
import {
  Briefcase,
  Users,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  Trash2,
  Eye,
  Send,
  Calendar,
  AlertCircle,
  Shield,
  Sparkles
} from 'lucide-react';
import { UserProfile, JobListing, JobApplication } from '../types';
import { markJobApplicationAsAnsweredOrRead } from '../services/supabaseClient';
import { NewJobListingModal } from './NewJobListingModal';
import { JobApplicationModal } from './JobApplicationModal';
import { JobApplicantsModal } from './JobApplicantsModal';

interface JobListingsViewProps {
  currentUser: UserProfile;
  language: 'tr' | 'en';
  jobListings: JobListing[];
  onCreateListing: (listing: JobListing) => void;
  onDeleteListing: (id: string) => void;
  onSubmitApplication: (application: JobApplication) => void;
  onSelectUser?: (username: string) => void;
  onStartDirectChat?: (targetUser: UserProfile) => void;
}

export const JobListingsView: React.FC<JobListingsViewProps> = ({
  currentUser,
  language,
  jobListings,
  onCreateListing,
  onDeleteListing,
  onSubmitApplication,
  onSelectUser,
  onStartDirectChat
}) => {
  const [filterType, setFilterType] = useState<'all' | 'job' | 'team' | 'mine'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [selectedListingForApply, setSelectedListingForApply] = useState<JobListing | null>(null);
  const [selectedListingForApplicants, setSelectedListingForApplicants] = useState<JobListing | null>(null);

  const filteredListings = useMemo(() => {
    return jobListings.filter((job) => {
      if (!job || !job.id) return false;
      const authorUsername = job.author?.username || '';
      const authorDisplayName = job.author?.display_name || '';

      const currentUsername = (currentUser?.username || '').toLowerCase();

      // Type filter
      if (filterType === 'job' && job.type !== 'job') return false;
      if (filterType === 'team' && job.type !== 'team') return false;
      if (filterType === 'mine' && authorUsername.toLowerCase() !== currentUsername) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = (job.title || '').toLowerCase().includes(q);
        const matchesDesc = (job.description || '').toLowerCase().includes(q);
        const matchesAuthor = authorUsername.toLowerCase().includes(q) || authorDisplayName.toLowerCase().includes(q);
        if (!matchesTitle && !matchesDesc && !matchesAuthor) return false;
      }

      return true;
    });
  }, [jobListings, filterType, searchQuery, currentUser.username]);

  return (
    <div className="c4e-screen content-column pb-16 text-white">
      {/* Sticky Header */}
      <div className="c4e-topbar z-20 px-5 py-3.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.07] text-zinc-300">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
              <span>{language === 'tr' ? 'İş & Ekip İlanları' : 'Job & Team Listings'}</span>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.07] text-[12px] text-zinc-400 font-mono">
                {jobListings.length}
              </span>
            </h2>
            <p className="text-[13px] text-zinc-500 font-mono hidden sm:block">
              {language === 'tr' ? 'Projelerinize ekip arkadaşı bulun veya yeni fırsatlara başvurun' : 'Find teammates or apply to software opportunities'}
            </p>
          </div>
        </div>

        {/* Top Button to Create Listing */}
        <button
          type="button"
          onClick={() => setIsNewModalOpen(true)}
          className="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-bold transition-all shadow-md active:scale-[0.98] flex items-center gap-1.5 cursor-pointer flex-shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{language === 'tr' ? 'İlan Oluştur' : 'Create Listing'}</span>
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="p-4 border-b border-white/[0.07] space-y-3 bg-black/25">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-3 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={language === 'tr' ? 'İlan başlığı, teknoloji veya açıklamalarda ara...' : 'Search listings, tech, or descriptions...'}
            className="c4e-input w-full pl-10 pr-4 py-2.5 text-xs text-white placeholder-zinc-500"
          />
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setFilterType('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              filterType === 'all'
                ? 'bg-white/[0.07] text-white border border-white/[0.12]'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
            }`}
          >
            {language === 'tr' ? 'Tümü' : 'All'}
          </button>
          <button
            type="button"
            onClick={() => setFilterType('job')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
              filterType === 'job'
                ? 'bg-white/[0.07] text-white border border-white/[0.12]'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>{language === 'tr' ? 'İş İlanları' : 'Jobs'}</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterType('team')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
              filterType === 'team'
                ? 'bg-white/[0.07] text-white border border-white/[0.12]'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{language === 'tr' ? 'Ekip İlanları' : 'Teams'}</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterType('mine')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              filterType === 'mine'
                ? 'bg-white/[0.07] text-white border border-white/[0.12]'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
            }`}
          >
            {language === 'tr' ? 'Benim İlanlarım' : 'My Listings'}
          </button>
        </div>
      </div>

      {/* Listing Cards List */}
      <div className="p-4 space-y-3.5">
        {filteredListings.length === 0 ? (
          <div className="c4e-card p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-white/[0.04] border border-white/[0.07] flex items-center justify-center mx-auto text-zinc-500">
              <Briefcase className="w-6 h-6 text-zinc-400" />
            </div>
            <h3 className="text-sm font-bold text-white">
              {language === 'tr' ? 'Henüz İlan Bulunmuyor' : 'No Listings Found'}
            </h3>
            <p className="text-xs text-zinc-500 max-w-sm mx-auto">
              {language === 'tr'
                ? 'İlk ilanı siz oluşturarak ekibinize yeni geliştiriciler kazandırabilirsiniz.'
                : 'Create the first listing to recruit developers for your team.'}
            </p>
            <button
              type="button"
              onClick={() => setIsNewModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-bold transition-all shadow-md inline-flex items-center gap-1.5 cursor-pointer mt-2"
            >
              <Plus className="w-4 h-4" />
              <span>{language === 'tr' ? 'İlan Oluştur' : 'Create Listing'}</span>
            </button>
          </div>
        ) : (
          filteredListings.map((job) => {
            const authorUsername = job.author?.username || 'anonim';
            const authorDisplayName = job.author?.display_name || authorUsername;
            const authorAvatar = job.author?.avatar_url || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150';
            const authorRole = job.author?.role;

            const isOwner = (currentUser?.username && authorUsername) 
              ? authorUsername.toLowerCase() === currentUser.username.toLowerCase()
              : false;
            /*
             * "Başvurdu mu?" KONTROLÜ ARTIK BÜYÜK/KÜÇÜK HARFE DUYARSIZ.
             *
             * Eskiden üç karşılaştırma da birebir eşitlikti. Kullanıcı adı veritabanında
             * "Nylithra", oturumda "nylithra" olarak durduğunda hiçbiri tutmuyordu ve
             * başvuru yapıldıktan sonra bile "Başvur" düğmesi duruyordu — kullanıcı
             * tekrar tekrar başvurmayı deniyor, sunucu sessizce yok sayıyordu.
             *
             * `currentUser.id` karşılaştırması kaldırıldı: `applied_by` artık yalnızca
             * kullanıcı adı taşıyor (başvuru gönderen tarafta da öyle yazılıyor), kimlik
             * koymak yalnızca yanlış eşleşme üretiyordu.
             */
            const meLower = (currentUser?.username || '').toLowerCase().trim();
            const hasApplied = Boolean(meLower) && (
              (job.applied_by || []).some((u) => (u || '').toLowerCase().trim() === meLower) ||
              (job.applications || []).some(
                (a) => (a.applicant_username || '').toLowerCase().trim() === meLower
              )
            );

            return (
              <div
                key={job.id}
                className="c4e-card p-5 space-y-4"
              >
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={authorAvatar}
                      alt={authorDisplayName}
                      className="w-10 h-10 rounded-full object-cover ring-1 ring-white/[0.08] cursor-pointer"
                      onClick={() => onSelectUser && onSelectUser(authorUsername)}
                    />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onSelectUser && onSelectUser(authorUsername)}
                          className="font-bold text-white text-xs hover:underline cursor-pointer py-1 -my-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {authorDisplayName}
                        </button>
                        <span className="text-[13px] text-zinc-500 font-mono">@{authorUsername}</span>
                        <span className="text-zinc-600">·</span>
                        <span className="text-[13px] text-zinc-500 font-mono">{job.time_ago || 'Yeni'}</span>
                      </div>
                      {authorRole && (
                        <span className="text-[12px] text-zinc-400 font-mono">{authorRole}</span>
                      )}
                    </div>
                  </div>

                  {/* Type Badge & Action */}
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-3 py-1 rounded-full text-[13px] font-bold border flex items-center gap-1.5 ${
                        job.type === 'job'
                          ? 'bg-white/[0.04] border-white/[0.12] text-zinc-200'
                          : 'bg-white/[0.04] border-white/[0.12] text-zinc-200'
                      }`}
                    >
                      {job.type === 'job' ? <Briefcase className="w-3 h-3" /> : <Users className="w-3 h-3" />}
                      <span>{job.type === 'job' ? (language === 'tr' ? 'İş İlanı' : 'Job') : (language === 'tr' ? 'Ekip İlanı' : 'Team')}</span>
                    </span>

                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => onDeleteListing(job.id)}
                        className="p-1.5 rounded-lg text-zinc-600 hover:text-red-400 transition-colors cursor-pointer"
                        title={language === 'tr' ? 'İlanı Sil' : 'Delete Listing'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Title & Description */}
                <div className="space-y-1.5">
                  <h3 className="text-sm font-bold text-white tracking-tight leading-snug">
                    {job.title}
                  </h3>
                  <p className="text-xs text-zinc-300 leading-relaxed font-sans whitespace-pre-line">
                    {job.description}
                  </p>
                </div>

                {/* Card Footer Info & Buttons */}
                <div className="pt-3 border-t border-white/[0.07] flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-4 text-xs font-mono text-zinc-400">
                    <div className="c4e-card flex items-center gap-1.5 px-2.5 py-1">
                      <span className="text-[12px] uppercase text-zinc-500">{language === 'tr' ? 'Kontenjan:' : 'Quota:'}</span>
                      <span className="text-white font-bold">{job.quota}</span>
                    </div>

                    <div className="c4e-card flex items-center gap-1.5 px-2.5 py-1">
                      <span className="text-[12px] uppercase text-zinc-500">{language === 'tr' ? 'Başvuru:' : 'Applications:'}</span>
                      {/*
                        `||` yerine `Math.max`: ilk değer 0 olduğunda `||` ikinciye
                        düşüyordu, ama ikisi de aynı gerçeğin iki ölçüsü. Satırdaki
                        sayaç başvuruları GÖREMEYEN için tek kaynak, dizinin uzunluğu
                        ise görebilen için. Büyük olan doğru olanı.
                      */}
                      <span className="text-white font-bold">
                        {Math.max(Number(job.applications_count) || 0, job.applications?.length || 0)}
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2">
                    {isOwner ? (
                      <button
                        type="button"
                        onClick={() => {
                          markJobApplicationAsAnsweredOrRead(job.id);
                          setSelectedListingForApplicants(job);
                        }}
                        className="c4e-ghost px-3.5 py-1.5 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-zinc-300" />
                        <span>
                          {/*
                            * Sayı `applications_count` sütunundan okunuyor, dizinin
                            * uzunluğundan değil. Dizi RLS'e tabi: ilan sahibi hepsini
                            * görür ama satır henüz birleştirilmemişse (ilk yüklemede)
                            * dizi boş gelir ve düğme "(0)" yazardı. Sütun her zaman
                            * doğru sayıyı taşıyor; dizi doluysa ikisinin büyüğü alınıyor.
                            */}
                          {language === 'tr' ? 'Başvuruları Gör' : 'View Applicants'} (
                          {Math.max(Number(job.applications_count) || 0, job.applications?.length || 0)})
                        </span>
                      </button>
                    ) : hasApplied ? (
                      <div className="px-3.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-bold text-xs flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{language === 'tr' ? 'Başvuruldu' : 'Applied'}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedListingForApply(job)}
                        className="px-4 py-1.5 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-bold text-xs flex items-center gap-1.5 transition-all shadow-md active:scale-[0.98] cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{language === 'tr' ? 'Başvur' : 'Apply'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modals */}
      <NewJobListingModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        currentUser={currentUser}
        language={language}
        onCreateListing={onCreateListing}
      />

      <JobApplicationModal
        isOpen={Boolean(selectedListingForApply)}
        onClose={() => setSelectedListingForApply(null)}
        listing={selectedListingForApply}
        currentUser={currentUser}
        language={language}
        onSubmitApplication={onSubmitApplication}
      />

      <JobApplicantsModal
        isOpen={Boolean(selectedListingForApplicants)}
        onClose={() => setSelectedListingForApplicants(null)}
        listing={selectedListingForApplicants}
        language={language}
        onSelectUser={onSelectUser}
        onStartDirectChat={onStartDirectChat}
      />
    </div>
  );
};
