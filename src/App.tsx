import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  SUMS_COLLECTIONS,
  VIEW_LABELS,
  type AccessRequest,
  type AuditLog,
  type StaffInvite,
  type SumsCollection,
  type SumsRecord,
  type SumsView,
  type UserProfile,
} from './data/sumsSchema';
import { displayUserHandle, getFriendlyDbError, isSupabaseConfigured, supabase } from './lib/supabase';
import {
  checkBootstrapNeeded,
  ensureOrClaimUserProfile,
  fetchAccessRequests,
  fetchAuditLogs,
  fetchCollectionRows,
  fetchInvites,
  fetchUsers,
} from './lib/sumsService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider, useToast } from './components/ToastProvider';
import { SumsAuth } from './components/SumsAuth';
import { SumsDashboard } from './components/SumsDashboard';
import { SumsModuleView } from './components/SumsModuleView';
import { SumsSettings } from './components/SumsSettings';
import { MonthlyGeneratorView } from './components/MonthlyGeneratorView';
import { DailyGeneratorLogbookView } from './components/DailyGeneratorLogbookView';
import { EnergyTransformerView } from './components/EnergyTransformerView';
import { GmailView } from './components/GmailView';

const EMPTY_DATA: Record<SumsCollection, SumsRecord[]> = {
  generators: [],
};

const NAV_KEYS: SumsView[] = ['dashboard', 'daily_logbook', 'monthly_generator', 'energy_transformer', 'generators', 'gmail', 'settings'];

function SumsApp() {
  const { notify } = useToast();
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sums-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [bn, setBn] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [view, setView] = useState<SumsView>('dashboard');
  const [statusMessage, setStatusMessage] = useState<string>('');

  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [pendingRequest, setPendingRequest] = useState<AccessRequest | null>(null);
  const [bootstrapNeeded, setBootstrapNeeded] = useState(false);
  const [migrationMissing, setMigrationMissing] = useState(false);

  const [loading, setLoading] = useState(false);
  const [allData, setAllData] = useState<Record<SumsCollection, SumsRecord[]>>(EMPTY_DATA);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('sums-theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  const loadAll = useCallback(
    async (active: UserProfile) => {
      setLoading(true);
      setStatusMessage('');
      try {
        const results = await Promise.all(SUMS_COLLECTIONS.map((c) => fetchCollectionRows(c)));
        const next: Record<SumsCollection, SumsRecord[]> = { ...EMPTY_DATA };
        SUMS_COLLECTIONS.forEach((c, idx) => {
          next[c] = results[idx];
        });
        setAllData(next);

        if (active.role === 'admin') {
          const [u, inv, req, aud] = await Promise.all([
            fetchUsers(),
            fetchInvites(),
            fetchAccessRequests(),
            fetchAuditLogs(),
          ]);
          setUsers(u);
          setInvites(inv);
          setRequests(req);
          setAuditLogs(aud);
        }
      } catch (error) {
        const fr = getFriendlyDbError(error, bn);
        setStatusMessage(`${fr.title}: ${fr.description}`);
        notify('error', fr.title, fr.description);
      } finally {
        setLoading(false);
      }
    },
    [bn, notify]
  );

  const refreshBootstrap = useCallback(async (): Promise<{ needed: boolean; migrationMissing: boolean }> => {
    if (!isSupabaseConfigured) return { needed: false, migrationMissing: false };
    const res = await checkBootstrapNeeded();
    setBootstrapNeeded(res.needed);
    setMigrationMissing(res.migrationMissing);
    return res;
  }, []);

  const resolveUser = useCallback(
    async (sbUser: User | null) => {
      setAuthUser(sbUser);
      if (!sbUser) {
        setProfile(null);
        setPendingRequest(null);
        await refreshBootstrap();
        setAuthReady(true);
        return;
      }
      const metaName =
        typeof sbUser.user_metadata?.full_name === 'string'
          ? sbUser.user_metadata.full_name
          : typeof sbUser.user_metadata?.display_name === 'string'
            ? sbUser.user_metadata.display_name
            : typeof sbUser.user_metadata?.username === 'string'
              ? sbUser.user_metadata.username
              : null;
      try {
        const { profile: resolved, pendingRequest: req } = await ensureOrClaimUserProfile({
          uid: sbUser.id,
          email: sbUser.email || '',
          displayName: metaName,
        });
        setProfile(resolved);
        setPendingRequest(req);
        setBootstrapNeeded(false);
        setMigrationMissing(false);
        if (resolved && resolved.status === 'active') {
          await loadAll(resolved);
        }
      } catch (error) {
        const fr = getFriendlyDbError(error, bn);
        setStatusMessage(`${fr.title}: ${fr.description}`);
        notify('error', fr.title, fr.description);
        setProfile(null);
      } finally {
        setAuthReady(true);
      }
    },
    [bn, loadAll, notify, refreshBootstrap]
  );

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      void resolveUser(data.session?.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      void resolveUser(session?.user ?? null);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [resolveUser]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setPendingRequest(null);
    setAllData(EMPTY_DATA);
    setUsers([]);
    setInvites([]);
    setRequests([]);
    setAuditLogs([]);
    setView('dashboard');
    notify('info', bn ? 'লগআউট সম্পন্ন হয়েছে' : 'Logged out');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="sums-glass rounded-2xl px-6 py-5 flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-[#91b7ae] border-t-[#00a66d] rounded-full animate-spin" />
          <span className="text-sm font-medium">
            {bn ? 'CSE Utility Log Management সংযুক্ত হচ্ছে...' : 'Connecting to CSE Utility Log Management...'}
          </span>
        </div>
      </div>
    );
  }

  if (!authUser || !profile || profile.status === 'suspended') {
    return (
      <SumsAuth
        bn={bn}
        dark={dark}
        onToggleLang={() => setBn((v) => !v)}
        onToggleTheme={() => setDark((v) => !v)}
        currentUser={authUser}
        bootstrapNeeded={bootstrapNeeded}
        migrationMissing={migrationMissing}
        onRecheckDatabase={refreshBootstrap}
        pendingRequest={pendingRequest}
        isSuspended={profile?.status === 'suspended'}
        onRefreshSession={async () => {
          const { data } = await supabase.auth.getUser();
          await resolveUser(data.user ?? null);
        }}
        onRequestSubmitted={(r) => setPendingRequest(r)}
      />
    );
  }

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="min-h-screen">
      {/* CSE Forest Green Sticky Top Header */}
      <header className="h-16 flex items-center gap-2 sm:gap-3 px-3 bg-[#05402e] text-white sticky top-0 z-30 shadow-sm border-b border-[#8dc63f]/30">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Menu"
          className="md:hidden px-2.5 py-1.5 rounded-lg border border-white/30 hover:bg-[#00994d] cursor-pointer text-base"
        >
          ☰
        </button>
        <img
          src={`${import.meta.env.BASE_URL}assets/aistudio/file_00000000d06491f58fa8db6db83a1d64_d4e1238e.png`}
          alt="CSE"
          className="hidden sm:block h-9 w-auto rounded-md object-contain bg-[#05402e] border border-white/25 shrink-0"
        />
        <strong className="flex-1 text-xs sm:text-sm md:text-base font-semibold truncate">
          {bn
            ? 'CSE Utility Log Management'
            : 'CSE Utility Log Management'}
        </strong>
        <button
          type="button"
          onClick={() => {
            setBn((v) => !v);
            setStatusMessage('');
          }}
          className="px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border border-white/35 hover:bg-[#00a66d] hover:border-[#00a66d] transition-colors cursor-pointer whitespace-nowrap"
        >
          {bn ? 'English' : 'বাংলা'}
        </button>
        <button
          type="button"
          onClick={() => setDark((v) => !v)}
          aria-label="Toggle theme"
          className="px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border border-white/35 hover:bg-[#00a66d] hover:border-[#00a66d] transition-colors cursor-pointer"
        >
          {dark ? '☀' : '◐'}
        </button>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border border-white/35 hover:bg-[#00a66d] hover:border-[#00a66d] transition-colors cursor-pointer whitespace-nowrap"
        >
          {bn ? 'লগআউট' : 'Logout'}
        </button>
      </header>

      {/* Mobile backdrop */}
      {menuOpen && (
        <div
          className="fixed inset-0 top-16 bg-black/45 z-20 md:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Preserved Fixed Sidebar Navigation */}
      <aside
        className={`fixed top-16 bottom-0 left-0 w-[220px] p-3 flex flex-col gap-1 overflow-y-auto z-20 transition-transform md:translate-x-0 ${
          menuOpen
            ? 'translate-x-0 bg-[#06473f] text-white shadow-xl'
            : '-translate-x-full bg-transparent'
        }`}
      >
        {NAV_KEYS.map((key) => {
          const active = view === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setView(key);
                setMenuOpen(false);
                setStatusMessage('');
              }}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium border transition-colors cursor-pointer flex items-center justify-between ${
                active
                  ? 'bg-[#00a66d] text-white border-[#00a66d]'
                  : menuOpen
                    ? 'border-white/20 text-white hover:bg-[#00a66d]'
                    : 'border-[#91b7ae]/70 hover:bg-[#00a66d] hover:text-white hover:border-[#00a66d]'
              }`}
            >
              <span className="truncate">{bn ? VIEW_LABELS[key].bn : VIEW_LABELS[key].en}</span>
              {key === 'settings' && profile.role === 'admin' && pendingCount > 0 && (
                <span className="text-xs font-mono ml-2">{pendingCount}</span>
              )}
            </button>
          );
        })}

        <div className="mt-auto pt-3 border-t border-[#91b7ae]/40 text-xs opacity-80 px-1">
          <p className="font-semibold truncate">{profile.displayName}</p>
          <p className="font-mono text-[11px] opacity-80 truncate">{displayUserHandle(profile)}</p>
          <p className="capitalize truncate">{profile.role}</p>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <main className="md:ml-[220px] p-3.5 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {bn ? VIEW_LABELS[view].bn : VIEW_LABELS[view].en}
          </h1>
          <span className="text-xs opacity-70 capitalize">
            {profile.role} · {profile.department}
          </span>
        </div>

        {statusMessage && (
          <div role="status" className="text-sm font-medium px-3 py-2 rounded-lg text-[#db7810] bg-[#db7810]/10 border border-[#db7810]/30">
            {statusMessage}
          </div>
        )}

        {view === 'dashboard' && (
          <SumsDashboard
            bn={bn}
            user={profile}
            data={allData}
            loading={loading}
            onRefresh={() => loadAll(profile)}
            onNavigate={setView}
          />
        )}

        {view === 'daily_logbook' && (
          <DailyGeneratorLogbookView bn={bn} user={profile} />
        )}

        {view === 'monthly_generator' && (
          <MonthlyGeneratorView bn={bn} user={profile} />
        )}

        {view === 'energy_transformer' && (
          <EnergyTransformerView bn={bn} user={profile} />
        )}

        {SUMS_COLLECTIONS.includes(view as SumsCollection) && (
          <SumsModuleView
            bn={bn}
            user={profile}
            collectionName={view as SumsCollection}
            allData={allData}
            onRefresh={() => loadAll(profile)}
          />
        )}

        {view === 'gmail' && <GmailView bn={bn} />}

        {view === 'settings' && (
          <SumsSettings
            bn={bn}
            user={profile}
            users={users}
            invites={invites}
            requests={requests}
            auditLogs={auditLogs}
            onRefresh={() => loadAll(profile)}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <SumsApp />
      </ToastProvider>
    </ErrorBoundary>
  );
}
