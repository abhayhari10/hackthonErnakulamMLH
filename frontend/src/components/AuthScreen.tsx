import React, { useState } from 'react';
import { api } from '../api';
import type { AuthResponse } from '../types';

interface AuthScreenProps {
  onAuthenticated: (auth: AuthResponse) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res =
        mode === 'signup'
          ? await api.signup({ name, email, password })
          : await api.login({ email, password });
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.demoLogin();
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open demo account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FEF7FF] px-4 py-10">
      <div className="animate-fade-rise w-full max-w-md space-y-6 rounded-2xl border border-[#BCAAD8]/40 bg-white p-7 shadow-sm">
        <div className="space-y-2 text-center">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full bg-[#D9C5FF] px-3.5 py-1 text-[12px] font-semibold text-[#4D3D6D]">
            <span className="material-symbols-outlined text-[16px]">checkroom</span>
           FitVault
          </div>
          <h1 className="font-headline text-[36px] leading-tight text-[#392B51]">
            Serving looks &amp; no gatekeeping
          </h1>
          <p className="text-[13px] font-medium text-[#675881]">
            Drop your fit pics, organize into vibe folders, and compare piece-by-piece prices across Indian stores.
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-full bg-[#F5EAFF] p-1 text-[13px] font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-full py-2 transition-colors duration-300 ${
              mode === 'login' ? 'bg-[#675788] text-[#FDF7FF]' : 'text-[#675881]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`rounded-full py-2 transition-colors duration-300 ${
              mode === 'signup' ? 'bg-[#675788] text-[#FDF7FF]' : 'text-[#675881]'
            }`}
          >
            Create account
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-[#FFDAD6] px-3.5 py-2.5 text-[12px] font-semibold text-[#410002]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-[#675881]">Full name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ananya Rao"
                className="w-full rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3.5 py-2.5 text-[14px] text-[#392B51] focus:border-[#675788] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[#675881]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3.5 py-2.5 text-[14px] text-[#392B51] focus:border-[#675788] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[#675881]">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3.5 py-2.5 text-[14px] text-[#392B51] focus:border-[#675788] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-[#675788] py-2.5 text-[14px] font-semibold text-[#FDF7FF] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {loading ? 'Please wait...' : mode === 'signup' ? 'Create private workspace' : 'Sign in'}
          </button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-[#BCAAD8]/40" />
          <span className="mx-3 shrink text-[11px] font-semibold uppercase tracking-wider text-[#675881]">
            or
          </span>
          <div className="flex-grow border-t border-[#BCAAD8]/40" />
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={handleDemo}
          className="w-full rounded-full bg-[#E9DEF8] py-2.5 text-[13px] font-semibold text-[#564E63] transition-colors duration-300 hover:bg-[#D9C5FF] hover:text-[#4D3D6D]"
        >
          Try instantly with Demo Account
        </button>
      </div>
    </div>
  );
};
