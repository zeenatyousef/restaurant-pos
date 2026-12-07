import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, LogIn, Moon, Sun } from 'lucide-react';
import { api } from '../../api';
import { useTheme } from './useTheme.js';

// OWNER: Rabia. Login screen for Cashier POS (/login).
export default function LoginPage({ onLoginSuccess }) {
  const navigate = useNavigate();
  const { isDark, toggleTheme } = useTheme();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }

    try {
      setSubmitting(true);
      await api.login(username.trim(), password);
      const user = await api.getMe();
      onLoginSuccess(user);
      navigate(user?.role === 'admin' ? '/admin' : '/pos', { replace: true });
    } catch (err) {
      api.logout();
      setError(err.message || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-orange-50/70 to-slate-200 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-4 transition-colors duration-150">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className="fixed top-4 right-4 w-11 h-11 rounded-xl bg-[var(--pos-card)] border border-[var(--pos-border)] text-[var(--pos-text)] shadow-sm flex items-center justify-center hover:border-[#EA580C] active:scale-[0.98] transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer"
      >
        {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
      </button>

      <div className="w-full max-w-md bg-[var(--pos-card)] rounded-2xl shadow-xl shadow-slate-900/10 border border-[var(--pos-border)] overflow-hidden p-6 sm:p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-16 h-16 rounded-full bg-[#EA580C] text-white flex items-center justify-center text-2xl font-extrabold tracking-tight shadow-lg shadow-orange-600/25">
            KD
          </div>
          <h1 className="mt-4 text-2xl font-bold text-[var(--pos-text)] tracking-tight">
            Khan Dera POS
          </h1>
          <p className="text-sm text-[var(--pos-muted)] mt-1">
            Sign in to start taking orders
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 px-4 py-3 text-sm font-semibold text-[#DC2626] dark:text-red-300 flex items-center gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="login-username"
              className="block text-sm font-semibold text-[var(--pos-text)] mb-1.5"
            >
              Username
            </label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              autoFocus
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError('');
              }}
              placeholder="Enter your username"
              className="w-full h-12 px-4 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-base text-[var(--pos-text)] placeholder:text-[var(--pos-muted)] focus:outline-none focus:ring-2 focus:ring-[#EA580C] focus:border-[#EA580C] focus:bg-[var(--pos-card)] transition duration-150"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-sm font-semibold text-[var(--pos-text)] mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                placeholder="Enter your password"
                className="w-full h-12 pl-4 pr-14 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-base text-[var(--pos-text)] placeholder:text-[var(--pos-muted)] focus:outline-none focus:ring-2 focus:ring-[#EA580C] focus:border-[#EA580C] focus:bg-[var(--pos-card)] transition duration-150"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-lg text-[var(--pos-muted)] hover:text-[var(--pos-text)] hover:bg-slate-200/60 dark:hover:bg-slate-700/60 cursor-pointer transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 mt-2 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] active:scale-[0.98] disabled:opacity-60 text-white font-bold text-base shadow-md shadow-orange-600/20 flex items-center justify-center gap-2 transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#EA580C] cursor-pointer"
          >
            <LogIn className="w-5 h-5" />
            <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
          </button>

        </form>

        <footer className="mt-6 pt-4 border-t border-[var(--pos-border)] flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-center text-[var(--pos-muted)]">
          <img
            src="/images/genz-logo.png"
            alt="Gen-Z Tech"
            className="h-5 w-auto shrink-0"
          />
          <span>
            &copy; {new Date().getFullYear()} Gen-Z Tech. All rights reserved. &middot; Powered by Gen-Z Tech
          </span>
        </footer>
      </div>
    </div>
  );
}
