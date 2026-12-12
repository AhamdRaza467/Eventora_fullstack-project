import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { AdminOrganizationsPage } from '../features/admin/AdminOrganizationsPage';
import {
  GuestOnlyRoute,
  ProtectedRoute,
  SuperAdminRoute,
} from '../features/auth/components/RouteGuards';
import { AccountPage } from '../features/auth/pages/AccountPage';
import { ForgotPasswordPage } from '../features/auth/pages/ForgotPasswordPage';
import { LoginPage } from '../features/auth/pages/LoginPage';
import { RegisterPage } from '../features/auth/pages/RegisterPage';
import { ResetPasswordPage } from '../features/auth/pages/ResetPasswordPage';
import { VerifyEmailPage } from '../features/auth/pages/VerifyEmailPage';
import { CheckoutPage } from '../features/checkout/CheckoutPage';
import { CreateEventPage } from '../features/events/CreateEventPage';
import { EventsDiscoveryPage } from '../features/events/EventsDiscoveryPage';
import { OrgEventManagePage } from '../features/events/OrgEventManagePage';
import { OrgEventsPage } from '../features/events/OrgEventsPage';
import { PublicEventDetailPage } from '../features/events/PublicEventDetailPage';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import { MyOrdersPage } from '../features/orders/MyOrdersPage';
import { OrderDetailPage } from '../features/orders/OrderDetailPage';
import { CreateOrganizationPage } from '../features/org-dashboard/CreateOrganizationPage';
import { OrganizationDashboardPage } from '../features/org-dashboard/OrganizationDashboardPage';
import { OrganizationsPage } from '../features/org-dashboard/OrganizationsPage';
import { PublicOrganizationPage } from '../features/org-dashboard/PublicOrganizationPage';
import { HomePage } from './HomePage';

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<GuestOnlyRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>

        <Route
          path="/"
          element={
            <Layout>
              <HomePage />
            </Layout>
          }
        />

        <Route
          path="/events"
          element={
            <Layout>
              <EventsDiscoveryPage />
            </Layout>
          }
        />

        <Route
          path="/events/:eventId"
          element={
            <Layout>
              <PublicEventDetailPage />
            </Layout>
          }
        />

        <Route
          path="/o/:slug"
          element={
            <Layout>
              <PublicOrganizationPage />
            </Layout>
          }
        />

        <Route element={<ProtectedRoute />}>
          <Route
            path="/account"
            element={
              <Layout>
                <AccountPage />
              </Layout>
            }
          />
          <Route
            path="/organizations"
            element={
              <Layout>
                <OrganizationsPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/new"
            element={
              <Layout>
                <CreateOrganizationPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId"
            element={
              <Layout>
                <OrganizationDashboardPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId/events"
            element={
              <Layout>
                <OrgEventsPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId/events/new"
            element={
              <Layout>
                <CreateEventPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId/events/:eventId"
            element={
              <Layout>
                <OrgEventManagePage />
              </Layout>
            }
          />
          <Route
            path="/events/:eventId/checkout"
            element={
              <Layout>
                <CheckoutPage />
              </Layout>
            }
          />
          <Route
            path="/orders"
            element={
              <Layout>
                <MyOrdersPage />
              </Layout>
            }
          />
          <Route
            path="/orders/:orderId"
            element={
              <Layout>
                <OrderDetailPage />
              </Layout>
            }
          />
          <Route
            path="/notifications"
            element={
              <Layout>
                <NotificationsPage />
              </Layout>
            }
          />
        </Route>

        <Route element={<SuperAdminRoute />}>
          <Route
            path="/admin/organizations"
            element={
              <Layout>
                <AdminOrganizationsPage />
              </Layout>
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
