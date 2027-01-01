import { useState, type FormEvent } from 'react';
import { Check, Eye, EyeOff, KeyRound, Trash2, UserPlus, X } from 'lucide-react';
import type {
  AccessRequest,
  AuditLog,
  StaffInvite,
  UserProfile,
  UserRole,
  UserStatus,
} from '../data/sumsSchema';
import {
  adminCreateUser,
  adminResetUserPassword,
  approveAccessRequest,
  deleteStaffInvite,
  deleteUserProfile,
  formatTimestamp,
  rejectAccessRequest,
  toggleStaffInvite,
  updateUserRoleOrStatus,
} from '../lib/sumsService';
import {
  displayUserHandle,
  getFriendlyAuthError,
  getFriendlyDbError,
  isValidUsername,
  normalizeUsername,
  supabase,
} from '../lib/supabase';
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

  // Admin: create new staff user with username + password
  const [newName, setNewName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [newDept, setNewDept] = useState('Substation Operations');
  const [newRole, setNewRole] = useState<UserRole>('operator');

  // Pending request role selectors
  const [reqRoles, setReqRoles] = useState<Record<string, UserRole>>({});

  // Admin inline reset password & delete confirmation
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPassValue, setResetPassValue] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);
  const [deleteTargetUid, setDeleteTargetUid] = useState<string | null>(null);

  // Self password change (available to every role)
  const [myPass, setMyPass] = useState('');
  const [myPassConfirm, setMyPassConfirm] = useState('');
  const [showMyPass, setShowMyPass] = useState(false);

  const [busy, setBusy] = useState<string | null>(null);

  const pending = requests.filter((r) => r.status === 'pending');

  const handleChangeMyPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (myPass.length < 6) {
      notify(
        'error',
        bn ? 'পাসওয়ার্ডটি ছোট' : 'Password too short',
        bn ? 'কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' : 'Enter at least 6 characters.'
      );
      return;
    }
    if (myPass !== myPassConfirm) {
      notify(
        'error',
        bn ? 'পাসওয়ার্ড মেলেনি' : 'Passwords do not match',
        bn ? 'দুই ঘরে একই নতুন পাসওয়ার্ড লিখুন।' : 'Enter the same new password in both fields.'
      );
      return;
    }
    setBusy('my-pass');
    try {
      const { error } = await supabase.auth.updateUser({ password: myPass });
      if (error) throw error;
      setMyPass('');
      setMyPassConfirm('');
      notify(
        'success',
        bn ? 'পাসওয়ার্ড পরিবর্তন সফল' : 'Password updated',
        bn ? 'আপনার নতুন পাসওয়ার্ড সংরক্ষিত হয়েছে।' : 'Your new password has been saved.'
      );
    } catch (error) {
      const fr = getFriendlyAuthError(error, bn);
      notify('error', fr.title, fr.description);
    } finally {
      setBusy(null);
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedUsername = normalizeUsername(newUsername);
    if (!isValidUsername(cleanedUsername)) {
      notify(
        'error',
        bn ? 'সঠিক ইউজারনেম দিন' : 'Invalid username format',
        bn
          ? '৩-৪০ অক্ষরের মধ্যে ইংরেজি ছোট হাতের অক্ষর, সংখ্যা, ডট (.), আন্ডারস্কোর (_) বা হাইফেন (-) ব্যবহার করুন।'
          : 'Use 3-40 characters: letters, numbers, dot (.), underscore (_), or hyphen (-).'
      );
      return;
    }
    if (newPassword.length < 6) {
      notify(
        'error',
        bn ? 'পাসওয়ার্ডটি ছোট' : 'Password too short',
        bn ? 'কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' : 'Password must be at least 6 characters.'
      );
      return;
    }
    setBusy('create-user');
    try {
      await adminCreateUser({
        username: cleanedUsername,
        password: newPassword,
        displayName: newName.trim(),
        department: newDept.trim() || 'Operations',
        role: newRole,
      });
      setNewName('');
      setNewUsername('');
      setNewPassword('');
      await onRefresh();
      notify(
        'success',
        bn ? 'নতুন ইউজার তৈরি হয়েছে' : 'User created',
        `@${cleanedUsername} → ${newRole}`
      );
    } catch (error) {
      const fr = getFriendlyDbError(error, bn);
      notify('error', fr.title, fr.description);
    } finally {
      setBusy(null);
    }
  };

  const handleAdminResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPassValue.length < 6) {
      notify(
        'error',
        bn ? 'পাসওয়ার্ডটি ছোট' : 'Password too short',
        bn ? 'কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' : 'Password must be at least 6 characters.'
      );
      return;
    }
    setBusy(`reset-${resetTarget.uid}`);
    try {
      await adminResetUserPassword(resetTarget.uid, resetPassValue);
      const handle = displayUserHandle(resetTarget);
      setResetTarget(null);
      setResetPassValue('');
      await onRefresh();
      notify(
        'success',
        bn ? 'পাসওয়ার্ড আপডেট হয়েছে' : 'Password reset',
        bn ? `${handle}-এর নতুন পাসওয়ার্ড সেট করা হয়েছে।` : `Updated password for ${handle}.`
      );
    } catch (error) {
      const fr = getFriendlyDbError(error, bn);
      notify('error', fr.title, fr.description);
    } finally {
      setBusy(null);
    }
  };

  const renderMyPasswordCard = () => (
    <section className="sums-glass rounded-[18px] p-5 space-y-3">
      <div className="flex items-center gap-2">
        <KeyRound className="w-4 h-4 text-[#00a66d]" />
        <h3 className="text-base font-semibold">
          {bn ? 'নিজের পাসওয়ার্ড পরিবর্তন করুন' : 'Change my password'}
        </h3>
      </div>
      <form
        onSubmit={handleChangeMyPassword}
        className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3 items-center"
      >
        <div className="relative">
          <input
            type={showMyPass ? 'text' : 'password'}
            required
            minLength={6}
            autoComplete="new-password"
            value={myPass}
            onChange={(e) => setMyPass(e.target.value)}
            placeholder={bn ? 'নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'New password (min 6 chars)'}
            className="w-full p-2.5 pr-10 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
          />
          <button
            type="button"
            onClick={() => setShowMyPass((v) => !v)}
            aria-label="Toggle password visibility"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
          >
            {showMyPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        <input
          type={showMyPass ? 'text' : 'password'}
          required
          minLength={6}
          autoComplete="new-password"
          value={myPassConfirm}
          onChange={(e) => setMyPassConfirm(e.target.value)}
          placeholder={bn ? 'পাসওয়ার্ড নিশ্চিত করুন' : 'Confirm new password'}
          className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
        />
        <button
          type="submit"
          disabled={busy === 'my-pass'}
          className="py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white text-sm font-medium cursor-pointer disabled:opacity-60"
        >
          {busy === 'my-pass'
            ? bn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'
            : bn ? 'পাসওয়ার্ড আপডেট' : 'Update password'}
        </button>
      </form>
    </section>
  );

  if (user.role !== 'admin') {
    return (
      <div className="space-y-5">
        <section className="sums-glass rounded-[18px] p-5 space-y-2">
          <h2 className="text-lg font-semibold">{bn ? 'অ্যাকাউন্ট তথ্য' : 'Account summary'}</h2>
          <p className="text-sm opacity-80">
            {bn
              ? `আপনার অ্যাকাউন্ট (${displayUserHandle(user)}) "${user.role}" রোলে সক্রিয় আছে। নতুন ইউজার তৈরি বা পারমিশন শুধুমাত্র Admin পরিবর্তন করতে পারেন।`
              : `Signed in as ${displayUserHandle(user)} (${user.role}). User creation and permissions are managed by your Admin.`}
          </p>
        </section>
        {renderMyPasswordCard()}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Create New User (Username + Password + Role) */}
      <section className="sums-glass rounded-[18px] p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">
            {bn ? 'নতুন ইউজার তৈরি করুন (ইউজারনেম ও পাসওয়ার্ড)' : 'Create new user (Username & Password)'}
          </h2>
          <p className="text-xs opacity-75 mt-0.5">
            {bn
              ? 'কোনো ইমেইল ভেরিফিকেশন লাগবে না। তৈরি করার সাথে সাথেই ইউজার তার ইউজারনেম ও পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।'
              : 'No email verification required. New users can sign in immediately with their username and password.'}
          </p>
        </div>

        <form onSubmit={handleCreateUser} className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
          <input
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={bn ? 'পুরো নাম' : 'Full name'}
            className="p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
          />
          <input
            type="text"
            required
            autoCapitalize="none"
            spellCheck={false}
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            placeholder={bn ? 'ইউজারনেম (যেমন: rahim.ops)' : 'Username (e.g. rahim.ops)'}
            className="p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
          />
          <div className="relative">
            <input
              type={showNewPass ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={bn ? 'পাসওয়ার্ড (৬+ অক্ষর)' : 'Password (6+ chars)'}
              className="w-full p-2.5 pr-10 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
            />
            <button
              type="button"
              onClick={() => setShowNewPass((v) => !v)}
              aria-label="Toggle password visibility"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
            >
              {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <input
            type="text"
            maxLength={60}
            value={newDept}
            onChange={(e) => setNewDept(e.target.value)}
            placeholder={bn ? 'বিভাগ' : 'Department'}
            className="p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="p-2.5 rounded-lg border border-[#91b7ae] bg-white/70 dark:bg-[#0b232a] text-sm"
          >
            <option value="viewer">Viewer ({bn ? 'শুধু দেখা' : 'Read-only'})</option>
            <option value="operator">Operator ({bn ? 'এন্ট্রি ও এডিট' : 'Add & Edit'})</option>
            <option value="admin">Admin ({bn ? 'পূর্ণ নিয়ন্ত্রণ' : 'Full control'})</option>
          </select>
          <button
            type="submit"
            disabled={busy === 'create-user'}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white text-sm font-medium cursor-pointer disabled:opacity-60"
          >
            <UserPlus className="w-4 h-4" />
            {busy === 'create-user'
              ? bn ? 'তৈরি হচ্ছে...' : 'Creating...'
              : bn ? 'ইউজার তৈরি করুন' : 'Create user'}
          </button>
        </form>
      </section>

      {/* Pending Access Requests */}
      {pending.length > 0 && (
        <section className="sums-glass rounded-[18px] p-5 space-y-3">
          <h3 className="text-base font-semibold">
            {bn ? `অনুমোদনের অপেক্ষায় (${pending.length})` : `Pending requests (${pending.length})`}
          </h3>
          {pending.map((req) => (
            <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-[#94aaa8]/30 last:border-0">
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {req.displayName} · <span className="font-mono text-xs font-normal">{displayUserHandle(req)}</span>
                </p>
                <p className="text-xs opacity-75">
                  {req.department}
                  {req.reason ? ` · ${req.reason}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={reqRoles[req.id] || 'operator'}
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
                      await approveAccessRequest(user, req, reqRoles[req.id] || 'operator');
                      await onRefresh();
                      notify('success', bn ? 'অনুমোদন দেওয়া হয়েছে' : 'Approved');
                    } catch (err) {
                      const fr = getFriendlyDbError(err, bn);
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
                    } catch (err) {
                      const fr = getFriendlyDbError(err, bn);
                      notify('error', fr.title, fr.description);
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

      {/* Inline Admin Reset Password Form */}
      {resetTarget && (
        <section className="sums-glass rounded-[18px] p-5 border-2 border-[#00a66d]/50 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#00a66d]" />
              <h3 className="text-base font-semibold">
                {bn
                  ? `${displayUserHandle(resetTarget)}-এর নতুন পাসওয়ার্ড সেট করুন`
                  : `Set new password for ${displayUserHandle(resetTarget)}`}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setResetTarget(null);
                setResetPassValue('');
              }}
              aria-label="Cancel password reset"
              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleAdminResetPassword} className="flex flex-wrap gap-3 items-center">
            <div className="relative flex-1 min-w-[200px]">
              <input
                type={showResetPass ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={resetPassValue}
                onChange={(e) => setResetPassValue(e.target.value)}
                placeholder={bn ? 'নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'New password (min 6 chars)'}
                className="w-full p-2.5 pr-10 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
              />
              <button
                type="button"
                onClick={() => setShowResetPass((v) => !v)}
                aria-label="Toggle password visibility"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
              >
                {showResetPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={busy === `reset-${resetTarget.uid}`}
              className="py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white text-sm font-medium cursor-pointer disabled:opacity-60"
            >
              {bn ? 'পাসওয়ার্ড সেভ করুন' : 'Save password'}
            </button>
            <button
              type="button"
              onClick={() => {
                setResetTarget(null);
                setResetPassValue('');
              }}
              className="py-2.5 px-4 rounded-lg border border-[#91b7ae] text-sm cursor-pointer"
            >
              {bn ? 'বাতিল' : 'Cancel'}
            </button>
          </form>
        </section>
      )}

      {/* Staff Directory */}
      <section className="sums-glass rounded-[18px] p-5 space-y-3 overflow-x-auto">
        <h3 className="text-base font-semibold">
          {bn ? `স্টাফ তালিকা (${users.length})` : `Staff directory (${users.length})`}
        </h3>
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="border-b border-[#94aaa8]/40 text-left">
              <th className="p-2">{bn ? 'নাম' : 'Name'}</th>
              <th className="p-2">{bn ? 'ইউজারনেম' : 'Username'}</th>
              <th className="p-2">{bn ? 'বিভাগ' : 'Department'}</th>
              <th className="p-2">{bn ? 'রোল' : 'Role'}</th>
              <th className="p-2">{bn ? 'অবস্থা' : 'Status'}</th>
              <th className="p-2 text-right">{bn ? 'অ্যাকশন' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isSelf = u.uid === user.uid;
              const confirmingDelete = deleteTargetUid === u.uid;
              return (
                <tr key={u.uid} className="border-b border-[#94aaa8]/25">
                  <td className="p-2 whitespace-nowrap font-medium">{u.displayName}</td>
                  <td className="p-2 whitespace-nowrap font-mono text-xs">{displayUserHandle(u)}</td>
                  <td className="p-2 whitespace-nowrap text-xs opacity-80">{u.department}</td>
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
                        } catch (err) {
                          const fr = getFriendlyDbError(err, bn);
                          notify('error', fr.title, fr.description);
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
                        } catch (err) {
                          const fr = getFriendlyDbError(err, bn);
                          notify('error', fr.title, fr.description);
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
                  <td className="p-2 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(u);
                          setResetPassValue('');
                        }}
                        title={bn ? 'পাসওয়ার্ড পরিবর্তন' : 'Reset password'}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-[#91b7ae]/70 hover:bg-[#00a66d] hover:text-white hover:border-[#00a66d] cursor-pointer transition-colors"
                      >
                        <KeyRound className="w-3 h-3" />
                        {bn ? 'পাসওয়ার্ড' : 'Password'}
                      </button>
                      {!isSelf && (
                        confirmingDelete ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy === `del-${u.uid}`}
                              onClick={async () => {
                                setBusy(`del-${u.uid}`);
                                try {
                                  await deleteUserProfile(user, u);
                                  setDeleteTargetUid(null);
                                  await onRefresh();
                                  notify('info', bn ? 'ইউজার মুছে ফেলা হয়েছে' : 'User removed');
                                } catch (err) {
                                  const fr = getFriendlyDbError(err, bn);
                                  notify('error', fr.title, fr.description);
                                } finally {
                                  setBusy(null);
                                }
                              }}
                              className="px-2 py-1 text-xs rounded bg-red-600 text-white cursor-pointer"
                            >
                              {bn ? 'নিশ্চিত' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTargetUid(null)}
                              className="px-2 py-1 text-xs rounded border border-[#91b7ae] cursor-pointer"
                            >
                              {bn ? 'না' : 'No'}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeleteTargetUid(u.uid)}
                            className="p-1.5 rounded hover:bg-red-600 hover:text-white cursor-pointer transition-colors"
                            aria-label={`Remove ${displayUserHandle(u)}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Self Password Change */}
      {renderMyPasswordCard()}

      {/* Legacy invites shown only if any exist */}
      {invites.length > 0 && (
        <section className="sums-glass rounded-[18px] p-5 space-y-3 overflow-x-auto">
          <h3 className="text-base font-semibold">
            {bn ? `পুরাতন ইনভাইট (${invites.length})` : `Legacy invites (${invites.length})`}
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
              {invites.map((inv) => (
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
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Audit Logs */}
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
