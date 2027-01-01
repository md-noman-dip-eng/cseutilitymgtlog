import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Inbox,
  LogOut,
  Mail,
  MailOpen,
  RefreshCw,
  Search,
  Send,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  GmailAuthError,
  clearGmailToken,
  connectGmailWithGoogle,
  createGmailDraft,
  deleteGmailMessagePermanently,
  fetchGmailLabels,
  fetchGmailMessages,
  fetchGmailProfile,
  getCachedGmailEmail,
  getCachedGmailToken,
  initGmailAuthListener,
  modifyGmailMessageLabels,
  sendGmailMessage,
  trashGmailMessage,
  type GmailLabel,
  type GmailMessageSummary,
} from '../lib/gmailService';
import { useToast } from './ToastProvider';

type ConfirmAction =
  | { type: 'send'; to: string; subject: string; body: string }
  | { type: 'trash'; msg: GmailMessageSummary }
  | { type: 'delete'; msg: GmailMessageSummary };

const SYSTEM_FOLDERS: { id: string; en: string; bn: string; icon: typeof Inbox }[] = [
  { id: 'INBOX', en: 'Inbox', bn: 'ইনবক্স', icon: Inbox },
  { id: 'STARRED', en: 'Starred', bn: 'তারকাচিহ্নিত', icon: Star },
  { id: 'SENT', en: 'Sent', bn: 'পাঠানো', icon: Send },
  { id: 'DRAFT', en: 'Drafts', bn: 'খসড়া', icon: Mail },
  { id: 'TRASH', en: 'Trash', bn: 'ট্র্যাশ', icon: Trash2 },
];

export function GmailView({ bn }: { bn: boolean }) {
  const { notify } = useToast();

  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(!getCachedGmailToken());
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [connectedEmail, setConnectedEmail] = useState<string>(getCachedGmailEmail() || '');

  const [activeLabel, setActiveLabel] = useState('INBOX');
  const [labels, setLabels] = useState<GmailLabel[]>([]);
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [selected, setSelected] = useState<GmailMessageSummary | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [showCompose, setShowCompose] = useState(false);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const [confirmModal, setConfirmModal] = useState<ConfirmAction | null>(null);

  useEffect(() => {
    const unsub = initGmailAuthListener(() => {
      setNeedsAuth(true);
      setConnectedEmail('');
      setMessages([]);
      setSelected(null);
    });
    setNeedsAuth(!getCachedGmailToken());
    setIsCheckingAuth(false);
    return unsub;
  }, []);

  const loadMailbox = useCallback(
    async (labelId: string, queryText: string) => {
      if (!getCachedGmailToken()) {
        setNeedsAuth(true);
        return;
      }
      setLoading(true);
      setApiError(null);
      try {
        const [profile, allLabels, msgs] = await Promise.all([
          fetchGmailProfile(),
          fetchGmailLabels(),
          fetchGmailMessages({ labelId, query: queryText, maxResults: 20 }),
        ]);
        setConnectedEmail(profile.emailAddress);
        setLabels(allLabels.filter((l) => l.type === 'user'));
        setMessages(msgs);
        setSelected((prev) => (prev ? msgs.find((m) => m.id === prev.id) || null : null));
      } catch (error) {
        if (error instanceof GmailAuthError && error.status === 401) {
          setNeedsAuth(true);
          setAuthNotice(
            bn
              ? 'Gmail সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার Google দিয়ে কানেক্ট করুন।'
              : 'Your Gmail session expired. Please reconnect with Google.'
          );
        } else {
          const msg = error instanceof Error ? error.message : 'Unable to load Gmail messages.';
          setApiError(msg);
          notify('error', bn ? 'Gmail লোড ব্যর্থ' : 'Failed to load Gmail', msg);
        }
      } finally {
        setLoading(false);
      }
    },
    [bn, notify]
  );

  useEffect(() => {
    if (!needsAuth && getCachedGmailToken()) {
      void loadMailbox(activeLabel, activeQuery);
    }
  }, [needsAuth, activeLabel, activeQuery, loadMailbox]);

  const handleConnect = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await connectGmailWithGoogle();
      setConnectedEmail(res.email);
      setNeedsAuth(false);
      notify('success', bn ? 'Gmail সংযুক্ত হয়েছে' : 'Gmail connected', res.email);
    } catch (error) {
      if (error instanceof GmailAuthError && error.status === 302) {
        setAuthNotice(
          bn
            ? 'Google অনুমোদনের জন্য রিডাইরেক্ট করা হচ্ছে...'
            : 'Redirecting to Google to authorize Gmail access...'
        );
        return;
      }
      const msg = error instanceof Error ? error.message : 'Sign-in cancelled or blocked.';
      setAuthNotice(
        bn
          ? 'Google সাইন ইন সম্পন্ন করা যায়নি। Supabase Google OAuth সেটিংস যাচাই করে আবার চেষ্টা করুন।'
          : `Sign-in failed: ${msg}. Verify Google OAuth settings in Supabase Dashboard and try again.`
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleDisconnect = () => {
    clearGmailToken();
    setNeedsAuth(true);
    setConnectedEmail('');
    setMessages([]);
    setSelected(null);
    setShowCompose(false);
    setConfirmModal(null);
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  const handleToggleRead = async (msg: GmailMessageSummary) => {
    setBusyAction(true);
    try {
      if (msg.unread) {
        await modifyGmailMessageLabels(msg.id, [], ['UNREAD']);
      } else {
        await modifyGmailMessageLabels(msg.id, ['UNREAD'], []);
      }
      await loadMailbox(activeLabel, activeQuery);
    } catch (error) {
      if (error instanceof GmailAuthError && error.status === 401) {
        setNeedsAuth(true);
      } else {
        notify('error', bn ? 'আপডেট ব্যর্থ' : 'Update failed', error instanceof Error ? error.message : '');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!to.trim() && !subject.trim() && !body.trim()) {
      notify('warning', bn ? 'খসড়া খালি রাখা যাবে না' : 'Draft is empty');
      return;
    }
    setBusyAction(true);
    try {
      await createGmailDraft(to.trim(), subject.trim(), body);
      notify('success', bn ? 'খসড়া সংরক্ষিত হয়েছে' : 'Draft saved');
      setShowCompose(false);
      setTo('');
      setSubject('');
      setBody('');
      if (activeLabel === 'DRAFT') await loadMailbox('DRAFT', '');
    } catch (error) {
      if (error instanceof GmailAuthError && error.status === 401) setNeedsAuth(true);
      else notify('error', bn ? 'খসড়া সংরক্ষণ ব্যর্থ' : 'Failed to save draft', error instanceof Error ? error.message : '');
    } finally {
      setBusyAction(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmModal) return;
    setBusyAction(true);
    try {
      if (confirmModal.type === 'send') {
        await sendGmailMessage(confirmModal.to, confirmModal.subject, confirmModal.body);
        notify('success', bn ? 'ইমেইল পাঠানো হয়েছে' : 'Email sent successfully');
        setShowCompose(false);
        setTo('');
        setSubject('');
        setBody('');
        if (activeLabel === 'SENT') await loadMailbox('SENT', '');
      } else if (confirmModal.type === 'trash') {
        await trashGmailMessage(confirmModal.msg.id);
        notify('success', bn ? 'ইমেইল ট্র্যাশে সরানো হয়েছে' : 'Moved to Trash');
        setSelected(null);
        await loadMailbox(activeLabel, activeQuery);
      } else if (confirmModal.type === 'delete') {
        await deleteGmailMessagePermanently(confirmModal.msg.id);
        notify('success', bn ? 'ইমেইল স্থায়ীভাবে মুছে ফেলা হয়েছে' : 'Email permanently deleted');
        setSelected(null);
        await loadMailbox(activeLabel, activeQuery);
      }
      setConfirmModal(null);
    } catch (error) {
      if (error instanceof GmailAuthError && error.status === 401) {
        setNeedsAuth(true);
        setConfirmModal(null);
      } else {
        notify('error', bn ? 'কাজটি সম্পন্ন হয়নি' : 'Action failed', error instanceof Error ? error.message : '');
      }
    } finally {
      setBusyAction(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="sums-glass rounded-2xl p-10 flex items-center justify-center gap-3 text-sm">
        <RefreshCw className="w-4 h-4 animate-spin text-[#00994d]" />
        {bn ? 'Gmail অবস্থা যাচাই হচ্ছে...' : 'Checking Gmail connection...'}
      </div>
    );
  }

  // Signed-out Gmail connect screen with official Sign in with Google button
  if (needsAuth) {
    return (
      <div className="sums-glass rounded-2xl p-8 max-w-lg mx-auto text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#05402e] text-[#8dc63f] flex items-center justify-center mx-auto">
          <Mail className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-semibold">
          {bn ? 'Gmail কানেক্ট করুন' : 'Connect Gmail'}
        </h2>
        <p className="text-sm opacity-80 leading-relaxed">
          {bn
            ? 'আপনার অনুমতি সাপেক্ষে ইনবক্স পড়া, ইউটিলিটি বিল বা ইনভয়েস খোঁজা এবং রিপোর্ট ইমেইল পাঠাতে Google অ্যাকাউন্ট দিয়ে Gmail সংযুক্ত করুন।'
            : 'Connect your Google account to read your inbox, search utility invoices, save drafts, and send emails directly from CSE Utility Log Management.'}
        </p>

        {authNotice && (
          <div className="text-xs text-left p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{authNotice}</span>
          </div>
        )}

        <button
          type="button"
          disabled={isSigningIn}
          onClick={() => void handleConnect()}
          className="mx-auto inline-flex items-center gap-3 px-5 py-2.5 rounded-md bg-white text-[#1f1f1f] border border-[#dadce0] shadow-sm hover:bg-[#f8f9fa] active:bg-[#f1f3f4] font-medium text-sm transition-colors cursor-pointer disabled:opacity-60"
        >
          <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="w-5 h-5 shrink-0">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          <span>{isSigningIn ? (bn ? 'সংযুক্ত হচ্ছে...' : 'Connecting...') : 'Sign in with Google'}</span>
        </button>

        <p className="text-[11px] opacity-65">
          {bn
            ? 'নিরাপত্তার জন্য অ্যাক্সেস টোকেন শুধু মেমোরিতে থাকে—ব্রাউজার স্টোরেজে সংরক্ষিত হয় না।'
            : 'For your security, Gmail access tokens stay strictly in memory and are cleared when you disconnect.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="sums-glass rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Mail className="w-4 h-4 text-[#00994d] shrink-0" />
          <span className="text-xs sm:text-sm font-semibold truncate">{connectedEmail || 'Gmail'}</span>
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-md">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 opacity-60 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={bn ? 'ইমেইল খুঁজুন (যেমন: invoice, DPDC)...' : 'Search emails (e.g. invoice, DPDC)...'}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80"
            />
          </div>
          <button type="submit" className="px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d] hover:text-white cursor-pointer">
            {bn ? 'খুঁজুন' : 'Search'}
          </button>
        </form>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setTo('');
              setSubject('');
              setBody('');
              setShowCompose(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#00994d] text-white hover:bg-[#05402e] cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {bn ? 'নতুন ইমেইল' : 'Compose'}
          </button>
          <button
            type="button"
            onClick={() => void loadMailbox(activeLabel, activeQuery)}
            aria-label="Refresh Gmail"
            className="p-1.5 rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d] hover:text-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleDisconnect}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-red-600 hover:text-white cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            {bn ? 'বিচ্ছিন্ন' : 'Disconnect'}
          </button>
        </div>
      </div>

      {/* Folder/Label Bar */}
      <div className="flex flex-wrap gap-1.5">
        {SYSTEM_FOLDERS.map((f) => {
          const Icon = f.icon;
          const active = !activeQuery && activeLabel === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setActiveQuery('');
                setSearchInput('');
                setActiveLabel(f.id);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                active ? 'bg-[#00994d] text-white border-[#00994d]' : 'sums-glass border-[#91b7ae]/60 hover:bg-[#00994d]/15'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {bn ? f.bn : f.en}
            </button>
          );
        })}
        {labels.slice(0, 6).map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => {
              setActiveQuery('');
              setSearchInput('');
              setActiveLabel(l.id);
            }}
            className={`px-2.5 py-1.5 text-xs rounded-lg border cursor-pointer ${
              !activeQuery && activeLabel === l.id ? 'bg-[#05402e] text-white border-[#05402e]' : 'sums-glass border-[#91b7ae]/50'
            }`}
          >
            {l.name}
          </button>
        ))}
      </div>

      {apiError && (
        <div className="p-3 rounded-xl border border-red-500/40 bg-red-500/10 text-xs flex items-center justify-between gap-2">
          <span>{apiError}</span>
          <button type="button" onClick={() => void loadMailbox(activeLabel, activeQuery)} className="px-2.5 py-1 rounded bg-red-600 text-white cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* Compose Form */}
      {showCompose && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!to.trim()) {
              notify('warning', bn ? 'প্রাপকের ইমেইল দিন' : 'Recipient email is required');
              return;
            }
            setConfirmModal({ type: 'send', to: to.trim(), subject: subject.trim(), body });
          }}
          className="sums-glass rounded-2xl p-4 space-y-3 border border-[#00994d]/40"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">{bn ? 'নতুন ইমেইল লিখুন' : 'Compose Email'}</h3>
            <button type="button" onClick={() => setShowCompose(false)} className="p-1 rounded hover:bg-slate-500/15 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid gap-2.5 text-xs">
            <input
              type="email"
              required
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={bn ? 'প্রাপক (To) *' : 'Recipient email (To) *'}
              className="w-full px-3 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80"
            />
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={bn ? 'বিষয় (Subject)' : 'Subject'}
              className="w-full px-3 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80"
            />
            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={bn ? 'ইমেইলের মূল বার্তা লিখুন...' : 'Write your message...'}
              className="w-full px-3 py-2 rounded-lg border border-[#91b7ae]/70 bg-white/85 dark:bg-[#05291e]/80"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busyAction} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#00994d] text-white cursor-pointer disabled:opacity-60">
              <Send className="w-3.5 h-3.5" />
              {bn ? 'পাঠান' : 'Send Email'}
            </button>
            <button type="button" disabled={busyAction} onClick={() => void handleSaveDraft()} className="px-3 py-2 text-xs rounded-lg border border-[#91b7ae]/70 cursor-pointer">
              {bn ? 'খসড়া সেভ' : 'Save Draft'}
            </button>
          </div>
        </form>
      )}

      {/* Split Inbox / Reader Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Message List */}
        <div className="lg:col-span-5 sums-glass rounded-2xl overflow-hidden max-h-[560px] overflow-y-auto">
          {loading ? (
            <div className="p-4 space-y-2.5">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-14 rounded-lg bg-slate-500/10 animate-pulse" />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="p-8 text-center text-xs opacity-70">
              {bn ? 'এই ফোল্ডারে কোনো ইমেইল পাওয়া যায়নি।' : 'No emails found in this folder.'}
            </div>
          ) : (
            <ul className="divide-y divide-[#91b7ae]/25">
              {messages.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(m)}
                    className={`w-full text-left p-3 hover:bg-[#00994d]/10 transition-colors cursor-pointer ${
                      selected?.id === m.id ? 'bg-[#00994d]/15' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`truncate ${m.unread ? 'font-bold text-[#05402e] dark:text-[#8dc63f]' : 'opacity-85'}`}>
                        {m.from}
                      </span>
                      {m.unread && <span className="w-2 h-2 rounded-full bg-[#00994d] shrink-0" />}
                    </div>
                    <p className={`text-xs truncate mt-0.5 ${m.unread ? 'font-semibold' : ''}`}>{m.subject}</p>
                    <p className="text-[11px] opacity-65 truncate mt-0.5">{m.snippet}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Message Detail Pane */}
        <div className="lg:col-span-7 sums-glass rounded-2xl p-4 sm:p-5 min-h-[280px] flex flex-col">
          {!selected ? (
            <div className="flex-1 flex flex-col items-center justify-center text-xs opacity-65 gap-2">
              <MailOpen className="w-8 h-8 opacity-40" />
              <span>{bn ? 'পড়তে বাম পাশ থেকে একটি ইমেইল নির্বাচন করুন।' : 'Select an email to read its contents.'}</span>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#91b7ae]/30 pb-3">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold break-words">{selected.subject}</h3>
                  <p className="text-xs opacity-75 mt-1 break-words">From: {selected.from}</p>
                  {selected.to && <p className="text-xs opacity-70 break-words">To: {selected.to}</p>}
                  {selected.date && <p className="text-[11px] opacity-60 mt-0.5">{selected.date}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleToggleRead(selected)}
                    className="px-2.5 py-1 text-xs rounded-lg border border-[#91b7ae]/70 hover:bg-[#00994d] hover:text-white cursor-pointer"
                  >
                    {selected.unread ? (bn ? 'পড়া হিসেবে চিহ্নিত' : 'Mark Read') : (bn ? 'অপঠিত করুন' : 'Mark Unread')}
                  </button>
                  {activeLabel === 'TRASH' ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setConfirmModal({ type: 'delete', msg: selected })}
                      className="px-2.5 py-1 text-xs rounded-lg bg-red-600 text-white cursor-pointer"
                    >
                      {bn ? 'স্থায়ীভাবে মুছুন' : 'Delete Forever'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setConfirmModal({ type: 'trash', msg: selected })}
                      className="px-2.5 py-1 text-xs rounded-lg border border-red-400/70 text-red-600 hover:bg-red-600 hover:text-white cursor-pointer"
                    >
                      {bn ? 'ট্র্যাশে পাঠান' : 'Trash'}
                    </button>
                  )}
                </div>
              </div>
              <pre className="whitespace-pre-wrap break-words font-sans text-xs sm:text-sm leading-relaxed max-h-[420px] overflow-y-auto">
                {selected.bodyText || (bn ? '(কোনো টেক্সট পাওয়া যায়নি)' : '(No plain-text body)')}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Modal for Send / Trash / Permanent Delete */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="sums-glass rounded-2xl p-5 max-w-md w-full space-y-3 border border-[#00994d]/40">
            <h3 className="text-base font-semibold">
              {confirmModal.type === 'send'
                ? (bn ? 'ইমেইল পাঠানোর নিশ্চিতকরণ' : 'Confirm Send Email')
                : confirmModal.type === 'trash'
                  ? (bn ? 'ট্র্যাশে পাঠাবেন?' : 'Move Email to Trash?')
                  : (bn ? 'স্থায়ীভাবে মুছে ফেলবেন?' : 'Permanently Delete Email?')}
            </h3>
            <p className="text-xs opacity-80 leading-relaxed">
              {confirmModal.type === 'send'
                ? (bn
                    ? `আপনি কি "${confirmModal.to}" ঠিকানায় "${confirmModal.subject || '(বিষয় নেই)'}" ইমেইলটি পাঠাতে চান?`
                    : `Send "${confirmModal.subject || '(No subject)'}" to ${confirmModal.to}?`)
                : confirmModal.type === 'trash'
                  ? (bn
                      ? `"${confirmModal.msg.subject}" ইমেইলটি ট্র্যাশে সরানো হবে।`
                      : `Move "${confirmModal.msg.subject}" to Trash?`)
                  : (bn
                      ? `"${confirmModal.msg.subject}" স্থায়ীভাবে মুছে যাবে। এটি আর ফিরিয়ে আনা যাবে না।`
                      : `Permanently delete "${confirmModal.msg.subject}"? This cannot be undone.`)}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setConfirmModal(null)}
                className="px-3.5 py-1.5 text-xs rounded-lg border border-[#91b7ae]/70 cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void executeConfirmedAction()}
                className={`px-4 py-1.5 text-xs font-semibold rounded-lg text-white cursor-pointer disabled:opacity-60 ${
                  confirmModal.type === 'send' ? 'bg-[#00994d]' : 'bg-red-600'
                }`}
              >
                {busyAction
                  ? (bn ? 'প্রক্রিয়াকরণ...' : 'Working...')
                  : confirmModal.type === 'send'
                    ? (bn ? 'হ্যাঁ, পাঠান' : 'Confirm & Send')
                    : (bn ? 'হ্যাঁ, নিশ্চিত করুন' : 'Confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
