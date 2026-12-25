import React, { useState } from 'react';
import { InstallButton } from '../pwa/install';
import { useConfig } from '../config';
import {
  User as UserIcon,
  Mail,
  Phone,
  Shield,
  Key,
  CheckCircle2,
  AlertCircle,
  LogOut,
  RefreshCw
} from 'lucide-react';
import { PageHeader } from './ui/PageKit';
import { User } from '../types';
import { api } from '../api/client';

interface ProfileViewProps {
  user: User;
  onUserUpdated: (user: User) => void;
  onLogout: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  onUserUpdated,
  onLogout
}) => {
  const { brandName } = useConfig();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone || '');
  const [newPassword, setNewPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setMsg({ type: 'error', text: 'Please enter your name.' }); return; }
    try {
      setSaving(true);
      setMsg(null);
      const res = await api.updateProfile({
        name,
        phone,
        password: newPassword || undefined,
        currentPassword: newPassword ? currentPassword : undefined
      });
      onUserUpdated(res.user);
      setNewPassword('');
      setCurrentPassword('');
      setMsg({ type: 'success', text: 'Profile updated successfully!' });
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message || 'Failed to update profile' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto w-full space-y-5 sm:space-y-6">
      <PageHeader icon={UserIcon} title="Account" subtitle="Your details, phone number and password." />

      {msg && (
        <div
          className={`p-4 rounded-2xl text-xs flex items-center gap-2.5 ${
            msg.type === 'success'
              ? 'bg-emerald-50/40 border border-emerald-500/30 text-emerald-700'
              : 'bg-rose-50/40 border border-rose-500/30 text-rose-700'
          }`}
        >
          {msg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-700" /> : <AlertCircle className="w-4 h-4 text-rose-600" />}
          <span>{msg.text}</span>
        </div>
      )}

      <form onSubmit={handleUpdate} noValidate className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4 shadow-xl">
        <div className="space-y-1">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Full Name</label>
          <div className="relative">
            <UserIcon className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              required
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Email Address</label>
          <div className="relative">
            <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
            <input
              type="email"
              value={user.email}
              disabled
              className="w-full bg-slate-950/50 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-400 cursor-not-allowed"
            />
          </div>
          <span className="text-[10px] text-slate-500">Email cannot be changed once registered</span>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Phone Number (Optional)</label>
          <div className="relative">
            <Phone className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
            <input
              type="text"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              placeholder="+234..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {user.hasPassword && (
          <div className="space-y-1 pt-2">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Current Password</label>
            <div className="relative">
              <Key className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
              <input
                type="password"
                value={currentPassword}
                onChange={e => setCurrentPassword(e.target.value)}
                placeholder="Only needed to change your password"
                autoComplete="current-password"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        )}

        <div className="space-y-1 pt-2">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
            {user.hasPassword ? 'New Password (leave blank to keep current)' : 'Set a Password (optional, you signed in with Google)'}
          </label>
          <div className="relative">
            <Key className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
            <input
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <InstallButton
          brand={brandName}
          label="Install app on this device"
          className="w-full px-4 py-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 border border-emerald-500/30 text-xs font-bold flex items-center justify-center gap-2"
        />

        <div className="flex items-center justify-between pt-4 border-t border-slate-800">
          <button
            type="button"
            onClick={onLogout}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-50/40 text-slate-400 hover:text-rose-700 border border-slate-700 text-xs font-bold flex items-center gap-2 transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-md shadow-emerald-500/20 disabled:opacity-50 flex items-center gap-2 transition-all"
          >
            {saving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-50" />
                <span>Saving...</span>
              </>
            ) : (
              <span>Save Changes</span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
