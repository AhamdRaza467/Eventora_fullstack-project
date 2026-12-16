import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { RouteNavigation } from '../components/RouteNavigation';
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
import { MockPaymentPage } from '../features/checkout/MockPaymentPage';
import { EventScannersPage } from '../features/checkin/EventScannersPage';
import { ScannerEventScanPage } from '../features/checkin/ScannerEventScanPage';
import { ScannerEventsPage } from '../features/checkin/ScannerEventsPage';
import { CreateEventPage } from '../features/events/CreateEventPage';
import { EventsDiscoveryPage } from '../features/events/EventsDiscoveryPage';
import { OrgEventManagePage } from '../features/events/OrgEventManagePage';
import { OrgEventsPage } from '../features/events/OrgEventsPage';
import { PublicEventDetailPage } from '../features/events/PublicEventDetailPage';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import { MyOrdersPage } from '../features/orders/MyOrdersPage';
import { OrderDetailPage } from '../features/orders/OrderDetailPage';
import { CreateOrganizationPage } from '../features/org-dashboard/CreateOrganizationPage';
import { OrgEventOrdersPage } from '../features/org-dashboard/OrgEventOrdersPage';
import { OrgEventReportsPage } from '../features/org-dashboard/OrgEventReportsPage';
import { OrgNeedsReviewPage } from '../features/org-dashboard/OrgNeedsReviewPage';
import { OrganizationDashboardPage } from '../features/org-dashboard/OrganizationDashboardPage';
import { OrganizationsPage } from '../features/org-dashboard/OrganizationsPage';
import { PublicOrganizationPage } from '../features/org-dashboard/PublicOrganizationPage';
import { MySupportPage } from '../features/support/MySupportPage';
import { OrgSupportInboxPage } from '../features/support/OrgSupportInboxPage';
import { SupportConversationPage } from '../features/support/SupportConversationPage';
import { MyTicketsPage } from '../features/tickets/MyTicketsPage';
import { TicketDetailPage } from '../features/tickets/TicketDetailPage';
import { HomePage } from './HomePage';
import { NotFoundPage } from './NotFoundPage';

export function AppRouter() {
  return (
    <BrowserRouter>
      <RouteNavigation />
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
            path="/organizations/:organizationId/events/:eventId/orders"
            element={
              <Layout>
                <OrgEventOrdersPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId/events/:eventId/scanners"
            element={
              <Layout>
                <EventScannersPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId/events/:eventId/reports"
            element={
              <Layout>
                <OrgEventReportsPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId/orders/needs-review"
            element={
              <Layout>
                <OrgNeedsReviewPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId/support"
            element={
              <Layout>
                <OrgSupportInboxPage />
              </Layout>
            }
          />
          <Route
            path="/organizations/:organizationId/support/:conversationId"
            element={
              <Layout>
                <SupportConversationPage />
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
            path="/mock-pay"
            element={
              <Layout>
                <MockPaymentPage />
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
            path="/tickets"
            element={
              <Layout>
                <MyTicketsPage />
              </Layout>
            }
          />
          <Route
            path="/tickets/:ticketId"
            element={
              <Layout>
                <TicketDetailPage />
              </Layout>
            }
          />
          <Route
            path="/scanner"
            element={
              <Layout>
                <ScannerEventsPage />
              </Layout>
            }
          />
          <Route
            path="/scanner/:eventId"
            element={
              <Layout>
                <ScannerEventScanPage />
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
          <Route
            path="/support"
            element={
              <Layout>
                <MySupportPage />
              </Layout>
            }
          />
          <Route
            path="/support/:conversationId"
            element={
              <Layout>
                <SupportConversationPage />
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

        <Route
          path="*"
          element={
            <Layout>
              <NotFoundPage />
            </Layout>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
