import { useState, type FormEvent } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import type {
  AccessRequest,
  AuditLog,
  StaffInvite,
  UserProfile,
  UserRole,
  UserStatus,
} from '../data/sumsSchema';
import {
  approveAccessRequest,
  createStaffInvite,
  deleteStaffInvite,
  deleteUserProfile,
  formatTimestamp,
  rejectAccessRequest,
  toggleStaffInvite,
  updateUserRoleOrStatus,
} from '../lib/sumsService';
import { getFriendlyFirestoreError } from '../lib/firebase';
import { useToast } from './ToastProvider';

interface SumsSettingsProps {
  bn: boolean;
  user: UserProfile;
  users: UserProfile[];
  invites: StaffInvite[];
  requests: AccessRequest[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
}

export function SumsSettings({
  bn,
  user,
  users,
  invites,
  requests,
  auditLogs,
  onRefresh,
}: SumsSettingsProps) {
  const { notify } = useToast();
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invDept, setInvDept] = useState('Substation Operations');
  const [invRole, setInvRole] = useState<UserRole>('operator');
  const [reqRoles, setReqRoles] = useState<Record<string, UserRole>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const pending = requests.filter((r) => r.status === 'pending');

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('invite');
    try {
      await createStaffInvite(user, {
        email: invEmail,
        displayName: invName,
        department: invDept,
        role: invRole,
      });
      setInvEmail('');
      setInvName('');
      await onRefresh();
      notify('success', bn ? 'ইনভাইট তৈরি হয়েছে' : 'Invite created', `${invEmail} → ${invRole}`);
    } catch (error) {
      const fr = getFriendlyFirestoreError(error);
      notify('error', fr.title, fr.description);
    } finally {
      setBusy(null);
    }
  };

  if (user.role !== 'admin') {
    return (
      <section className="sums-glass rounded-[18px] p-5 space-y-2">
        <h2 className="text-lg font-semibold">{bn ? 'সেটিংস' : 'Settings'}</h2>
        <p className="text-sm opacity-80">
          {bn
            ? `আপনার অ্যাকাউন্ট (${user.email}) "${user.role}" রোলে যুক্ত আছে। ইউজার পারমিশন ও ইনভাইট শুধুমাত্র Admin পরিবর্তন করতে পারেন।`
            : `Signed in as ${user.email} (${user.role}). Firebase permissions and staff invites are managed by your Admin.`}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <section className="sums-glass rounded-[18px] p-5 space-y-4">
        <h2 className="text-lg font-semibold">
          {bn ? 'নতুন স্টাফ অনুমোদন (ইনভাইট)' : 'Authorize new staff email'}
        </h2>
        <form onSubmit={handleInvite} className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
          <input
            type="email"
            required
            value={invEmail}
            onChange={(e) => setInvEmail(e.target.value)}
            placeholder="staff@office.com"
            className="p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
          />
          <input
            type="text"
            required
            minLength={2}
            value={invName}
            onChange={(e) => setInvName(e.target.value)}
            placeholder={bn ? 'পুরো নাম' : 'Full name'}
            className="p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
          />
          <input
            type="text"
            value={invDept}
            onChange={(e) => setInvDept(e.target.value)}
            placeholder={bn ? 'বিভাগ' : 'Department'}
            className="p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
          />
          <select
            value={invRole}
            onChange={(e) => setInvRole(e.target.value as UserRole)}
            className="p-2.5 rounded-lg border border-[#91b7ae] bg-white/70 dark:bg-[#0b232a] text-sm"
          >
            <option value="viewer">Viewer</option>
            <option value="operator">Operator</option>
            <option value="admin">Admin</option>
          </select>
          <button
            type="submit"
            disabled={busy === 'invite'}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {bn ? 'ইনভাইট যোগ করুন' : 'Add invite'}
          </button>
        </form>
      </section>

      {pending.length > 0 && (
        <section className="sums-glass rounded-[18px] p-5 space-y-3">
          <h3 className="text-base font-semibold">
            {bn ? `অপেক্ষমাণ অনুরোধ (${pending.length})` : `Pending requests (${pending.length})`}
          </h3>
          {pending.map((req) => (
            <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-[#94aaa8]/30 last:border-0">
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {req.displayName} · <span className="font-mono text-xs font-normal">{req.email}</span>
                </p>
                <p className="text-xs opacity-75">{req.department} · {req.reason}</p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={reqRoles[req.id] || 'viewer'}
                  onChange={(e) => setReqRoles((p) => ({ ...p, [req.id]: e.target.value as UserRole }))}
                  className="p-1.5 text-xs rounded-lg border border-[#91b7ae] bg-white/70 dark:bg-[#0b232a]"
                >
                  <option value="viewer">Viewer</option>
                  <option value="operator">Operator</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="button"
                  disabled={busy === req.id}
                  onClick={async () => {
                    setBusy(req.id);
                    try {
                      await approveAccessRequest(user, req, reqRoles[req.id] || 'viewer');
                      await onRefresh();
                      notify('success', bn ? 'অনুমোদন দেওয়া হয়েছে' : 'Approved');
                    } catch (err) {
                      const fr = getFriendlyFirestoreError(err);
                      notify('error', fr.title, fr.description);
                    } finally {
                      setBusy(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg bg-[#00a66d] text-white cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {bn ? 'অনুমোদন' : 'Approve'}
                </button>
                <button
                  type="button"
                  disabled={busy === req.id}
                  onClick={async () => {
                    setBusy(req.id);
                    try {
                      await rejectAccessRequest(user, req);
                      await onRefresh();
                      notify('info', bn ? 'বাতিল করা হয়েছে' : 'Rejected');
                    } finally {
                      setBusy(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg border border-[#91b7ae] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  {bn ? 'বাতিল' : 'Reject'}
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="sums-glass rounded-[18px] p-5 space-y-3 overflow-x-auto">
        <h3 className="text-base font-semibold">
          {bn ? `স্টাফ তালিকা (${users.length})` : `Staff directory (${users.length})`}
        </h3>
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="border-b border-[#94aaa8]/40 text-left">
              <th className="p-2">{bn ? 'নাম' : 'Name'}</th>
              <th className="p-2">{bn ? 'ইমেইল' : 'Email'}</th>
              <th className="p-2">{bn ? 'রোল' : 'Role'}</th>
              <th className="p-2">{bn ? 'অবস্থা' : 'Status'}</th>
              <th className="p-2 text-right">{bn ? 'অ্যাকশন' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isSelf = u.uid === user.uid;
              return (
                <tr key={u.uid} className="border-b border-[#94aaa8]/25">
                  <td className="p-2 whitespace-nowrap font-medium">{u.displayName}</td>
                  <td className="p-2 whitespace-nowrap font-mono text-xs">{u.email}</td>
                  <td className="p-2">
                    <select
                      disabled={isSelf || busy === u.uid}
                      value={u.role}
                      onChange={async (e) => {
                        setBusy(u.uid);
                        try {
                          await updateUserRoleOrStatus(user, u, e.target.value as UserRole, u.status);
                          await onRefresh();
                          notify('success', bn ? 'রোল আপডেট হয়েছে' : 'Role updated');
                        } finally {
                          setBusy(null);
                        }
                      }}
                      className="p-1 text-xs rounded border border-[#91b7ae] bg-white/70 dark:bg-[#0b232a] disabled:opacity-50"
                    >
                      <option value="viewer">viewer</option>
                      <option value="operator">operator</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td className="p-2">
                    <select
                      disabled={isSelf || busy === u.uid}
                      value={u.status}
                      onChange={async (e) => {
                        setBusy(u.uid);
                        try {
                          await updateUserRoleOrStatus(user, u, u.role, e.target.value as UserStatus);
                          await onRefresh();
                          notify('success', bn ? 'অবস্থা আপডেট হয়েছে' : 'Status updated');
                        } finally {
                          setBusy(null);
                        }
                      }}
                      className="p-1 text-xs rounded border border-[#91b7ae] bg-white/70 dark:bg-[#0b232a] disabled:opacity-50"
                    >
                      <option value="active">active</option>
                      <option value="suspended">suspended</option>
                    </select>
                  </td>
                  <td className="p-2 text-right">
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Remove ${u.email}?`)) return;
                          await deleteUserProfile(user, u);
                          await onRefresh();
                        }}
                        className="p-1.5 rounded hover:bg-red-600 hover:text-white cursor-pointer"
                        aria-label={`Remove ${u.email}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="sums-glass rounded-[18px] p-5 space-y-3 overflow-x-auto">
        <h3 className="text-base font-semibold">
          {bn ? `ইনভাইট তালিকা (${invites.length})` : `Staff invites (${invites.length})`}
        </h3>
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="border-b border-[#94aaa8]/40 text-left">
              <th className="p-2">{bn ? 'ইমেইল' : 'Email'}</th>
              <th className="p-2">{bn ? 'রোল' : 'Role'}</th>
              <th className="p-2">{bn ? 'অবস্থা' : 'State'}</th>
              <th className="p-2 text-right">{bn ? 'অ্যাকশন' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody>
            {invites.length === 0 ? (
              <tr><td colSpan={4} className="p-4 text-center opacity-65">{bn ? 'কোনো ইনভাইট নেই।' : 'No invites yet.'}</td></tr>
            ) : (
              invites.map((inv) => (
                <tr key={inv.id} className="border-b border-[#94aaa8]/25">
                  <td className="p-2 font-mono text-xs">{inv.email}</td>
                  <td className="p-2 capitalize">{inv.role}</td>
                  <td className="p-2 text-xs">{inv.claimed ? 'Claimed' : inv.active ? 'Active' : 'Paused'}</td>
                  <td className="p-2 text-right space-x-2">
                    {!inv.claimed && (
                      <button
                        type="button"
                        onClick={async () => {
                          await toggleStaffInvite(user, inv);
                          await onRefresh();
                        }}
                        className="text-xs underline cursor-pointer"
                      >
                        {inv.active ? 'Pause' : 'Enable'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteStaffInvite(user, inv);
                        await onRefresh();
                      }}
                      className="p-1 rounded hover:bg-red-600 hover:text-white cursor-pointer"
                      aria-label="Delete invite"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="sums-glass rounded-[18px] p-5 space-y-3 overflow-x-auto">
        <h3 className="text-base font-semibold">
          {bn ? 'নিরাপত্তা ও অডিট লগ' : 'Audit logs'}
        </h3>
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="border-b border-[#94aaa8]/40 text-left">
              <th className="p-2">{bn ? 'সময়' : 'Time'}</th>
              <th className="p-2">{bn ? 'ব্যবহারকারী' : 'Actor'}</th>
              <th className="p-2">{bn ? 'অ্যাকশন' : 'Action'}</th>
              <th className="p-2">{bn ? 'বিবরণ' : 'Summary'}</th>
            </tr>
          </thead>
          <tbody>
            {auditLogs.slice(0, 30).map((log) => (
              <tr key={log.id} className="border-b border-[#94aaa8]/25">
                <td className="p-2 font-mono text-xs whitespace-nowrap">{formatTimestamp(log.createdAt)}</td>
                <td className="p-2 whitespace-nowrap">{log.actorName} ({log.actorRole})</td>
                <td className="p-2 font-mono text-xs text-[#00a66d] whitespace-nowrap">{log.action}</td>
                <td className="p-2 text-xs">{log.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
