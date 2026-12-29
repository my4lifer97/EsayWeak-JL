import { Suspense, useEffect } from 'react'
import { createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import DocumentLanguage from '../components/DocumentLanguage'
import ImpersonationBanner from '../components/ImpersonationBanner'
import PlatformAdminProtectedRoute from '../components/PlatformAdminProtectedRoute'
import RouteErrorPage from '../components/RouteErrorPage'
import { AuthProvider } from '../lib/auth'
import { CustomerAuthProvider } from '../lib/customerAuth'
import Legal from '../pages/public/LegalPage'
import { lazyPage } from '../lib/lazyPage'
import { setBarStyle, setUpNativeApp } from '../lib/native'
import { PlatformAdminAuthProvider } from '../lib/platformAdminAuth'
import { ThemeProvider, useTheme } from '../lib/theme'
import Book from './customer/Book'
import { Booking, Bookings, DeleteAccount, Following, Thread } from './customer/Bookings'
import Business from './customer/Business'
import Login from './customer/Login'
import Notifications from './shared/Notifications'
import Quick from './customer/Quick'
import { Chats, Find, Home, Me } from './customer/Tabs'
import { Appointment, Appointments } from './owner/Appointments'
import { OwnerLogin, RequestAccount } from './owner/Auth'
import Calendar from './owner/Calendar'
import { OwnerChats, OwnerThread } from './owner/Chats'
import { CustomerCard, Customers } from './owner/Customers'
import Hours from './owner/Hours'
import Hub from './owner/Hub'
import { AlertSettings, BookingSettings, ChatSettings, InfoSettings, PlanSettings, SettingsMenu } from './owner/Settings'
import Today from './owner/Today'
import { PushBanner } from './PushBanner'
import { listenForPush } from './push'
import { CustomerOnly, Frame, OwnerOnly, ScrollTop, Shared, Tabs } from './shell'
import Search from './customer/Search'
import Start from './Start'
import { NoReviews, NoSeries } from './owner/Empty'
import { ToastHost } from './ui'

// Shared with the website, shown in the app's colours (app.css, .a-legacy).
const ForgotPassword = lazyPage(() => import('../pages/admin/ForgotPasswordPage'))
const SetPassword = lazyPage(() => import('../pages/admin/SetPasswordPage'))
const Recurring = lazyPage(() => import('../pages/admin/RecurringAppointmentsPage'))
const Services = lazyPage(() => import('../pages/admin/ServicesPage'))
const Reviews = lazyPage(() => import('../pages/admin/ReviewsPage'))
const Support = lazyPage(() => import('../pages/admin/SupportPage'))
const AppointmentLink = lazyPage(() => import('../pages/public/AppointmentPage'))
const WhatsAppLanding = lazyPage(() => import('../pages/public/WhatsAppLandingPage'))
const AdminLogin = lazyPage(() => import('../pages/platform-admin/LoginPage'))
const AdminHome = lazyPage(() => import('../pages/platform-admin/DashboardPage'))
const AdminBusiness = lazyPage(() => import('../pages/platform-admin/BusinessDetailPage'))
const AdminCustomer = lazyPage(() => import('../pages/platform-admin/CustomerDetailPage'))
const AdminRequests = lazyPage(() => import('../pages/platform-admin/RequestsPage'))
const AdminSupport = lazyPage(() => import('../pages/platform-admin/SupportPage'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Without a connection a request fails and the screen says so. By default it would wait
      // silently, and an owner with a full day would read "0 appointments".
      networkMode: 'always',
      refetchOnReconnect: true,
      // As on the website: a 4xx won't change on a retry.
      retry: (count, error) => {
        const status = (error as { response?: { status?: number } })?.response?.status
        return !(status !== undefined && status >= 400 && status < 500) && navigator.onLine && count < 2
      },
    },
  },
})

// The app uses the website's own addresses, so links in shared code and in messages lead to the
// matching app screen. New screens sit under /account and /admin, which no business can be named.
export const routes = createRoutesFromElements(
  <Route errorElement={<RouteErrorPage />} element={<><DocumentLanguage /><ScrollTop /><ImpersonationBanner /><ToastHost /><PushBanner /><Suspense fallback={null}><Outlet /></Suspense></>}>
    <Route path="/" element={<Start />} />

    <Route element={<Frame side="customer" />}>
      <Route path="/login" element={<Login />} />
      <Route element={<CustomerOnly />}>
        <Route element={<Tabs side="customer" />}>
          <Route path="/account/home" element={<Home />} />
          <Route path="/account/bookings" element={<Bookings />} />
          <Route path="/browse" element={<Find />} />
          <Route path="/account/chats" element={<Chats />} />
          <Route path="/account/notifications" element={<Notifications side="customer" />} />
        </Route>
        <Route path="/account/bookings/:id" element={<Booking />} />
        <Route path="/account/me" element={<Me />} />
        <Route path="/account/quick" element={<Quick />} />
        <Route path="/account/search" element={<Search />} />
        <Route path="/account/following" element={<Following />} />
        <Route path="/account/chats/:slug" element={<Thread />} />
        <Route path="/:slug/book" element={<Book />} />
      </Route>
      <Route path="/account/delete" element={<DeleteAccount />} />
      <Route path="/:slug" element={<Business />} />
      <Route element={<Shared side="customer" back="/" />}>
        <Route path="/terms" element={<Legal doc="terms" />} />
        <Route path="/privacy" element={<Legal doc="privacy" />} />
        <Route path="/accessibility" element={<Legal doc="accessibility" />} />
        <Route path="/:slug/appointments/:id" element={<AppointmentLink />} />
        <Route path="/:slug/w/:token" element={<WhatsAppLanding />} />
      </Route>
    </Route>

    <Route element={<Frame side="owner" />}>
      <Route path="/admin/login" element={<OwnerLogin />} />
      <Route path="/admin/register" element={<Navigate to="/request-business-account" replace />} />
      <Route path="/request-business-account" element={<RequestAccount />} />
      <Route element={<Shared side="owner" back="/admin/login" />}><Route path="/admin/forgot-password" element={<ForgotPassword />} /></Route>
      <Route element={<OwnerOnly />}>
        <Route element={<Shared side="owner" back="/" />}><Route path="/admin/set-password" element={<SetPassword />} /></Route>
        <Route element={<Tabs side="owner" />}>
          <Route path="/admin/dashboard" element={<Today />} />
          <Route path="/admin/calendar" element={<Calendar />} />
          <Route path="/admin/chats" element={<OwnerChats />} />
          <Route path="/admin/notifications" element={<Notifications side="owner" />} />
          <Route path="/admin/business" element={<Hub />} />
        </Route>
        <Route path="/admin/appointments" element={<Appointments />} />
        <Route path="/admin/appointments/:id" element={<Appointment />} />
        <Route path="/admin/app-chats/:accountId" element={<OwnerThread />} />
        <Route path="/admin/posts" element={<Navigate to="/admin/business?tab=posts" replace />} />
        <Route path="/admin/settings" element={<SettingsMenu />} />
        <Route path="/admin/settings/info" element={<InfoSettings />} />
        <Route path="/admin/settings/booking" element={<BookingSettings />} />
        <Route path="/admin/settings/alerts" element={<AlertSettings />} />
        <Route path="/admin/settings/chat" element={<ChatSettings />} />
        <Route path="/admin/settings/plan" element={<PlanSettings />} />
        <Route path="/admin/schedule" element={<Hours />} />
        <Route path="/admin/customers" element={<Customers />} />
        <Route path="/admin/customers/:id" element={<CustomerCard />} />
        <Route element={<Shared side="owner" back="/admin/business" title="calLegendRecurring" />}><Route path="/admin/recurring" element={<Recurring empty={(add) => <NoSeries onAdd={add} />} />} /></Route>
        <Route element={<Shared side="owner" back="/admin/business" title="services" />}><Route path="/admin/services" element={<Services app />} /></Route>
        <Route element={<Shared side="owner" back="/admin/business" title="reviews" />}><Route path="/admin/reviews" element={<Reviews empty={<NoReviews />} />} /></Route>
        <Route element={<Shared side="owner" back="/admin/business" title="navSupport" />}><Route path="/admin/support" element={<Support />} /></Route>
      </Route>
    </Route>

    {/* The Torlink team's own pages, English only as on the website. */}
    <Route element={<Frame side="admin" />}>
      <Route element={<Shared side="admin" back="/" />}><Route path="/platform-admin/login" element={<AdminLogin />} /></Route>
      <Route element={<PlatformAdminProtectedRoute />}>
        <Route element={<Shared side="admin" back="/platform-admin" />}>
          <Route path="/platform-admin" element={<AdminHome />} />
          <Route path="/platform-admin/businesses/:id" element={<AdminBusiness />} />
          <Route path="/platform-admin/customers/:id" element={<AdminCustomer />} />
          <Route path="/platform-admin/requests" element={<AdminRequests />} />
          <Route path="/platform-admin/support" element={<AdminSupport />} />
        </Route>
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Route>,
)

const router = createBrowserRouter(routes)
// What is on the screen is read again when a notification arrives and when the app is opened again.
// Not settings, hours and services: an owner may be in the middle of changing them.
const LIVE = ['appointments', 'my-bookings', 'app-chats', 'app-chat', 'notifications', 'owner-customers', 'feed', 'book-day']
const refresh = () => { for (const key of LIVE) void queryClient.invalidateQueries({ queryKey: [key] }) }
void setUpNativeApp((path) => void router.navigate(path), refresh)
void listenForPush((path) => void router.navigate(path), refresh).catch(() => {})

// The phone's own clock and battery icons stay readable on the app's background.
function BarStyle() {
  const { theme } = useTheme()
  useEffect(() => { void setBarStyle(theme) }, [theme])
  return null
}

export default function App() {
  return (
    <ThemeProvider>
      <BarStyle />
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <CustomerAuthProvider>
            <PlatformAdminAuthProvider>
              <RouterProvider router={router} />
            </PlatformAdminAuthProvider>
          </CustomerAuthProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
