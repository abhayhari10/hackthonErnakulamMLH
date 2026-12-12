import React, { useState } from 'react';
import { LogOut, ShieldCheck, Trash2 } from 'lucide-react';
import { api, authMediaUrl } from '../api';
import type { UploadedImage, User } from '../types';

interface SettingsViewProps {
  user: User;
  uploads: UploadedImage[];
  onUserUpdated: (user: User) => void;
  onRefreshUploads: () => Promise<void>;
  onLoggedOut: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  uploads,
  onUserUpdated,
  onRefreshUploads,
  onLoggedOut,
}) => {
  const [name, setName] = useState(user.name);
  const [priceAlerts, setPriceAlerts] = useState(user.price_alerts_enabled);
  const [emailAlerts, setEmailAlerts] = useState(user.email_notifications_enabled);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const updated = await api.updateAccount({
        name: name.trim() || user.name,
        price_alerts_enabled: priceAlerts,
        email_notifications_enabled: emailAlerts,
      });
      onUserUpdated(updated);
      setStatusMsg('Preferences saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteImage = async (img: UploadedImage) => {
    if (!window.confirm(`Delete uploaded photo "${img.original_filename}"? Saved outfit pieces will remain.`)) {
      return;
    }
    await api.deleteUpload(img.id);
    await onRefreshUploads();
  };

  const handleDeleteAccount = async () => {
    if (
      !window.confirm(
        'Permanently delete your FitVault account, uploaded images, outfits, and wishlist data? This cannot be undone.'
      )
    ) {
      return;
    }
    await api.deleteAccount();
    onLoggedOut();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-headline text-[32px] leading-tight text-[#392B51]">Settings</h1>
          <p className="mt-1 text-sm font-medium text-[#675881]">
            Account, currency, privacy controls, and uploaded image management.
          </p>
        </div>
        <button
          type="button"
          onClick={onLoggedOut}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#E9DEF8] px-4 py-2 text-xs font-semibold text-[#564E63] hover:bg-[#D9C5FF]"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>

      {/* Account & Preferences */}
      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-2xl border border-[#E7E2DA] bg-white p-5"
      >
        <h2 className="text-sm font-semibold text-[#1B1917]">Profile & Preferences</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#6E6A65]">Display name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#6E6A65]">Email</label>
            <input
              disabled
              value={user.email}
              className="w-full rounded-lg border border-[#E5DFD6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#6E6A65]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#6E6A65]">Currency</label>
            <input
              disabled
              value="INR (₹) — India-first"
              className="w-full rounded-lg border border-[#E5DFD6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#6E6A65]"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-[#EFEAE2] pt-3">
          <label className="flex items-center gap-2.5 text-xs text-[#1B1917]">
            <input
              type="checkbox"
              checked={priceAlerts}
              onChange={(e) => setPriceAlerts(e.target.checked)}
              className="h-4 w-4 accent-[#4E3E66]"
            />
            Show in-app target price indicators on Wishlist items
          </label>
          <label className="flex items-center gap-2.5 text-xs text-[#1B1917]">
            <input
              type="checkbox"
              checked={emailAlerts}
              onChange={(e) => setEmailAlerts(e.target.checked)}
              className="h-4 w-4 accent-[#4E3E66]"
            />
            Email price alert preference (for scheduled Phase 2 alerts)
          </label>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-[#2E6B4E]">{statusMsg || ''}</span>
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-[#675788] px-4 py-2 text-xs font-semibold text-[#FDF7FF] hover:opacity-90"
          >
            {saving ? 'Saving...' : 'Save preferences'}
          </button>
        </div>
      </form>

      {/* Private Uploaded Images Control */}
      <div className="space-y-3 rounded-2xl border border-[#E7E2DA] bg-white p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#4E3E66]" />
          <h2 className="text-sm font-semibold text-[#1B1917]">
            Private Uploaded Images ({uploads.length})
          </h2>
        </div>
        <p className="text-xs text-[#6E6A65]">
          All inspiration screenshots are private to your account and never shared publicly. You can delete any uploaded photo here at any time.
        </p>

        {uploads.length === 0 ? (
          <p className="py-4 text-xs text-[#6E6A65]">No uploaded images stored right now.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {uploads.map((img) => (
              <div
                key={img.id}
                className="flex flex-col overflow-hidden rounded-xl border border-[#E5DFD6] bg-[#FAF8F5]"
              >
                <img
                  src={authMediaUrl(img.image_url)}
                  alt={img.original_filename}
                  className="h-36 w-full object-cover"
                />
                <div className="flex items-center justify-between gap-2 p-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#1B1917]">
                      {img.original_filename}
                    </p>
                    <p className="text-[10px] text-[#6E6A65]">
                      {img.width}×{img.height}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteImage(img)}
                    title="Delete uploaded image"
                    className="rounded-lg p-1.5 text-[#7A2E45] hover:bg-[#7A2E45]/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Danger Zone */}
      <div className="rounded-2xl border border-[#7A2E45]/25 bg-white p-5">
        <h2 className="text-sm font-semibold text-[#7A2E45]">Delete Account & Data</h2>
        <p className="mt-1 text-xs text-[#6E6A65]">
          Permanently erase your account, all uploaded screenshots, saved outfits, wishlist items, and purchase records.
        </p>
        <button
          type="button"
          onClick={handleDeleteAccount}
          className="mt-3 rounded-xl border border-[#7A2E45]/40 bg-[#7A2E45]/8 px-4 py-2 text-xs font-semibold text-[#7A2E45] hover:bg-[#7A2E45]/15"
        >
          Delete my account permanently
        </button>
      </div>
    </div>
  );
};
