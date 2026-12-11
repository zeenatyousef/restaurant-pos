import { Navigate, Route, Routes } from 'react-router-dom';
import AdminLayout from './AdminLayout.jsx';
import CreditReportPage from './CreditReportPage.jsx';
import CustomersPage from './CustomersPage.jsx';
import DashboardPage from './DashboardPage.jsx';
import MenuPage from './MenuPage.jsx';
import MonthlyReportPage from './MonthlyReportPage.jsx';
import PurchasesPage from './PurchasesPage.jsx';
import SalesHistoryPage from './SalesHistoryPage.jsx';
import SettingsPage from './SettingsPage.jsx';
import UsersPage from './UsersPage.jsx';

// OWNER: Zeenat. Admin panel (/admin/*).
export default function AdminPage({ user, onLogout }) {
  return (
    <Routes>
      <Route element={<AdminLayout user={user} onLogout={onLogout} />}>
        <Route index element={<DashboardPage />} />
        <Route path="menu" element={<MenuPage />} />
        <Route path="purchases" element={<PurchasesPage />} />
        <Route path="sales" element={<SalesHistoryPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="credit-report" element={<CreditReportPage />} />
        <Route path="reports" element={<MonthlyReportPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="users" element={<UsersPage currentUser={user} />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  );
}
