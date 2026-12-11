import { useEffect, useState } from 'react';
import {
  BarChart3,
  Clock,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Receipt,
  Settings,
  ShoppingCart,
  Sun,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { api } from '../../api';
import { BrandFooter, ChangePasswordModal, ToastProvider } from '../../components';
import { useTheme } from '../pos/useTheme.js';

const NAV_ITEMS = [
  { to: '/admin', label: 'Dashboard', Icon: LayoutDashboard, end: true },
  { to: '/admin/menu', label: 'Menu & Deals', Icon: UtensilsCrossed },
  { to: '/admin/purchases', label: 'Purchases & Expenses', Icon: ShoppingCart },
  { to: '/admin/sales', label: 'Sales History', Icon: Receipt },
  { to: '/admin/customers', label: 'Customers (Udhar)', Icon: Users },
  { to: '/admin/credit-report', label: 'Udhar Report', Icon: Clock },
  { to: '/admin/reports', label: 'Monthly Report', Icon: BarChart3 },
  { to: '/admin/settings', label: 'Settings', Icon: Settings },
  { to: '/admin/users', label: 'Users', Icon: Users },
];

function formatClock(date) {
  return date.toLocaleString('en-PK', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminLayout({ user, onLogout }) {
  const { isDark, toggleTheme } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  const renderNavLinks = (onNavigate) => (
    <nav className="space-y-1">
      {NAV_ITEMS.map(({ to, label, Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-3 px-3.5 h-11 rounded-xl text-sm font-semibold transition duration-150 ${
              isActive
                ? 'bg-[#EA580C] text-white shadow-sm shadow-orange-600/20'
                : 'text-[var(--pos-text)] hover:bg-[var(--pos-surface)]'
            }`
          }
        >
          <Icon className="w-4 h-4 shrink-0" />
          <span className="truncate">{label}</span>
        </NavLink>
      ))}
    </nav>
  );

  return (
    <ToastProvider>
      <div className="min-h-screen flex flex-col bg-[var(--pos-bg)] text-[var(--pos-text)] transition-colors duration-150">
      {/* Dark Slate Header matching Rabia's POS */}
      <header className="bg-[#0F172A] text-white px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2.5 shrink-0 border-b border-slate-800 sticky top-0 z-30">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center cursor-pointer transition duration-150"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="w-10 h-10 rounded-xl bg-[#EA580C] text-white flex items-center justify-center text-sm font-extrabold shadow-sm shrink-0">
            KD
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold leading-tight tracking-tight truncate">
                Khan Dera Admin
              </h1>
              {api.isMock && (
                <span className="hidden sm:inline-flex text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/30">
                  Mock
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 flex items-center gap-1">
              <Clock className="w-3 h-3 shrink-0" />
              <span>{formatClock(now)}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/pos"
            className="h-11 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-200 hover:text-white flex items-center gap-1.5 transition duration-150"
          >
            <ExternalLink className="w-4 h-4 shrink-0 text-orange-400" />
            <span className="hidden sm:inline">Cashier POS</span>
            <span className="sm:hidden">POS</span>
          </Link>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition duration-150 active:scale-[0.98] cursor-pointer"
          >
            {isDark ? (
              <Sun className="w-5 h-5 text-amber-400" />
            ) : (
              <Moon className="w-5 h-5" />
            )}
          </button>

          {user && (
            <div className="flex items-center gap-2 pl-2 border-l border-slate-700">
              <div className="hidden sm:block text-right leading-tight">
                <p className="text-xs sm:text-sm font-semibold text-white">
                  {user.name || user.username}
                </p>
                <p className="text-[11px] uppercase tracking-wider text-orange-400 font-bold">
                  {user.role}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChangePasswordOpen(true)}
                title="Change my password"
                aria-label="Change my password"
                className="h-11 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-200 hover:text-white flex items-center gap-1.5 transition duration-150 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">Password</span>
              </button>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="h-11 px-3 rounded-xl bg-slate-800 hover:bg-[#DC2626] text-xs sm:text-sm font-semibold text-slate-200 hover:text-white flex items-center gap-1.5 transition duration-150 cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 shrink-0 flex-col bg-[var(--pos-card)] border-r border-[var(--pos-border)] p-4 justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--pos-muted)] px-3 mb-2">
              Management
            </p>
            {renderNavLinks()}
          </div>
          <div className="pt-4 border-t border-[var(--pos-border)] text-xs text-[var(--pos-muted)] px-2">
            <p className="font-semibold text-[var(--pos-text)]">
              Khan Dera Restaurant
            </p>
            <p className="mt-0.5">Currency: PKR (Rs)</p>
          </div>
        </aside>

        {/* Mobile Drawer Sidebar */}
        {sidebarOpen && (
          <div
            className="lg:hidden fixed inset-0 z-50 flex bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setSidebarOpen(false)}
          >
            <aside
              className="w-72 max-w-[82vw] h-full bg-[var(--pos-card)] border-r border-[var(--pos-border)] p-4 flex flex-col justify-between shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-[var(--pos-border)]">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl bg-[#EA580C] text-white flex items-center justify-center text-xs font-extrabold">
                      KD
                    </div>
                    <span className="font-bold text-sm text-[var(--pos-text)]">
                      Admin Menu
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(false)}
                    aria-label="Close navigation menu"
                    className="w-10 h-10 rounded-xl bg-[var(--pos-surface)] border border-[var(--pos-border)] flex items-center justify-center text-[var(--pos-text)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {renderNavLinks(() => setSidebarOpen(false))}
              </div>
              <div className="pt-4 border-t border-[var(--pos-border)] text-xs text-[var(--pos-muted)] space-y-2">
                <p>Khan Dera Restaurant &amp; Fast Food</p>
                <BrandFooter compact />
              </div>
            </aside>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 overflow-y-auto flex flex-col">
          <div className="max-w-6xl w-full mx-auto flex-1">
            <Outlet />
          </div>
          <div className="max-w-6xl w-full mx-auto mt-8 pt-4 border-t border-[var(--pos-border)]">
            <BrandFooter />
          </div>
        </main>
      </div>

      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
      </div>
    </ToastProvider>
  );
}
