import React, { useEffect, useState, useRef, lazy, Suspense } from"react";
import {
 BrowserRouter as Router,
 Routes,
 Route,
 useLocation,
 useNavigate,
 useNavigationType,
 Link,
 Navigate,
} from"react-router-dom";
import { Provider, useDispatch, useSelector } from"react-redux";
import { store, AppDispatch } from"@/store";
import { restoreSession, clearSessionLocally, AUTH_EVENT_KEY } from "@/store/slices/authSlice";
import { Header } from"@/components/organisms/Header/Header";
import { Footer } from"@/components/organisms/Footer/Footer";
import { PageLoader } from "@/components/atoms/PageLoader";
import { HomePage } from"@/pages/HomePage/HomePage";
import { Login } from"@/pages/Login/Login";
import { ProtectedLayout } from"@/components/organisms/ProtectedLayout";
import { NotFound } from"@/pages/NotFound/NotFound";

import type { RootState } from "@/store";
import"@/styles/globals.css";

import SiteLogo from "@/assets/BeautyDoctors_logo_white.svg";
import AdminLayout from"@/components/layouts/AdminLayout";
import ClientLayout from"@/components/layouts/ClientLayout";
import { Toaster, toast } from"react-hot-toast";
import { ConfirmDialogHost } from "@/components/molecules/ConfirmDialog";
import { initializeFirebase, showBrowserNotification } from"@/services/firebase";
import { addNotification, fetchUnreadCount, setUnreadCount } from "@/store/slices/notificationsSlice";
import { receiveMessage, newConversation, conversationRead } from "@/store/slices/messagesSlice";
import { socketService } from "@/services/socket";
import { playMessageSound, playNotificationSound } from "@/utils/notificationSound";
import { isSafeRedirect } from "@/services/client";
import { applyRouteMeta } from "@/utils/seo";
import { GlobalDialer } from"./components/crm/GlobalDialer";
import { SystemGate } from"./components/SystemGate";

// Every page is its own chunk: a visitor downloads only the screens they open.

// Every page is its own chunk: a visitor downloads only the screens they open.
const Booking = lazy(() => import("@/pages/Booking/Booking").then((m) => ({ default: m.Booking })));
const Search = lazy(() => import("@/pages/Client/Search").then((m) => ({ default: m.Search })));
const ClinicDetails = lazy(() => import("@/pages/Client/ClinicDetails").then((m) => ({ default: m.ClinicDetails })));
const TreatmentDetails = lazy(() => import("@/pages/Client/TreatmentDetails").then((m) => ({ default: m.TreatmentDetails })));
const AppointmentBooking = lazy(() => import("@/pages/Client/AppointmentBooking").then((m) => ({ default: m.AppointmentBooking })));
const Appointments = lazy(() => import("@/pages/Client/Appointments").then((m) => ({ default: m.Appointments })));
const History = lazy(() => import("@/pages/Client/History").then((m) => ({ default: m.History })));
const ClinicProfile = lazy(() => import("@/pages/Clinic/Profile").then((m) => ({ default: m.Profile })));
const Diary = lazy(() => import("@/pages/Clinic/Diary").then((m) => ({ default: m.Diary })));
const SalesDiaryPage = lazy(() => import("./pages/CRM/SalesDiaryPage").then((m) => ({ default: m.SalesDiaryPage })));
const Availability = lazy(() => import("@/pages/Clinic/Availability").then((m) => ({ default: m.Availability })));
const Execution = lazy(() => import("@/pages/Clinic/Execution").then((m) => ({ default: m.Execution })));
const ClinicLayout = lazy(() => import("@/pages/Clinic/ClinicLayout"));
const ClinicDashboard = lazy(() => import("@/pages/Clinic/ClinicDashboard"));
const AppointmentsPage = lazy(() => import("@/pages/Clinic/AppointmentsPage"));
const ServicesPage = lazy(() => import("@/pages/Clinic/ServicesPage"));
const AvailabilityPage = lazy(() => import("@/pages/Clinic/AvailabilityPage"));
const AnalyticsPage = lazy(() => import("@/pages/Clinic/AnalyticsPage"));
const ClientsPage = lazy(() => import("@/pages/Clinic/ClientsPage"));
const ReviewsPage = lazy(() => import("@/pages/Clinic/ReviewsPage"));
const NotificationsPage = lazy(() => import("@/pages/Clinic/NotificationsPage"));
const BroadcastPage = lazy(() => import("@/pages/Admin/BroadcastPage"));
const ContactMessages = lazy(() => import("@/pages/Admin/ContactMessages"));
const SettingsPage = lazy(() => import("@/pages/Clinic/SettingsPage"));
const GoogleCalendarPage = lazy(() => import("@/pages/Clinic/GoogleCalendarPage"));
const StaffPage = lazy(() => import("@/pages/Clinic/StaffPage"));
const Customers = lazy(() => import("@/pages/CRM/Customers").then((m) => ({ default: m.Customers })));
const LostLeadsPage = lazy(() => import("@/pages/CRM/LostLeads").then((m) => ({ default: m.LostLeadsPage })));
const CustomerDetails = lazy(() => import("@/pages/CRM/CustomerDetails").then((m) => ({ default: m.CustomerDetails })));
const Tasks = lazy(() => import("@/pages/CRM/Tasks").then((m) => ({ default: m.Tasks })));
const Actions = lazy(() => import("@/pages/CRM/Action").then((m) => ({ default: m.Actions })));
const RepeatManagement = lazy(() => import("@/pages/CRM/RepeatManagement").then((m) => ({ default: m.RepeatManagement })));
const AdminDashboard = lazy(() => import("@/pages/Admin/Dashboard").then((m) => ({ default: m.Dashboard })));
const ManagerDashboard = lazy(() => import("./pages/Admin/ManagerDashboard/ManagerDashboard").then((m) => ({ default: m.ManagerDashboard })));
const AdminUsers = lazy(() => import("@/pages/Admin/Users").then((m) => ({ default: m.Users })));
const AdminClinics = lazy(() => import("@/pages/Admin/Clinics").then((m) => ({ default: m.Clinics })));
const ReviewModeration = lazy(() => import("@/pages/Admin/ReviewModeration").then((m) => ({ default: m.ReviewModeration })));
const AdminTherapyCatalog = lazy(() => import("@/pages/Admin/TherapyCatalog").then((m) => ({ default: m.TherapyCatalog })));
const Monitor = lazy(() => import("@/pages/Admin/Monitor").then((m) => ({ default: m.Monitor })));
const AdminWallet = lazy(() => import("@/pages/Admin/Wallet").then((m) => ({ default: m.Wallet })));
const AdminPayments = lazy(() => import("@/pages/Admin/Payments").then((m) => ({ default: m.Payments })));
const AdminGiftCards = lazy(() => import("@/pages/Admin/GiftCards").then((m) => ({ default: m.GiftCards })));
const AdminBlogManagement = lazy(() => import("@/pages/Admin/BlogManagement").then((m) => ({ default: m.BlogManagement })));
const AdminIntegrations = lazy(() => import("@/pages/Admin/Integrations").then((m) => ({ default: m.Integrations })));
const AccountInvitations = lazy(() => import("@/pages/Admin/AccountInvitations").then((m) => ({ default: m.AccountInvitations })));
const AdminNotificationSettings = lazy(() => import("@/pages/Admin/NotificationSettings").then((m) => ({ default: m.NotificationSettings })));
const AdminAuditLogs = lazy(() => import("@/pages/Admin/AuditLogs").then((m) => ({ default: m.AuditLogs })));
const SystemLists = lazy(() => import("./pages/Admin/SystemLists").then((m) => ({ default: m.SystemLists })));
const MyAccount = lazy(() => import("@/pages/Client/MyAccount").then((m) => ({ default: m.MyAccount })));
const PersonalDetails = lazy(() => import("@/pages/Client/AccountPages/PersonalDetails").then((m) => ({ default: m.PersonalDetails })));
const GiftCard = lazy(() => import("@/pages/Client/AccountPages/GiftCard").then((m) => ({ default: m.GiftCard })));
const Blog = lazy(() => import("@/pages/Client/Blog").then((m) => ({ default: m.Blog })));
const BlogPost = lazy(() => import("@/pages/Client/BlogPost").then((m) => ({ default: m.BlogPost })));
const Treatments = lazy(() => import("@/pages/Client/Treatments").then((m) => ({ default: m.Treatments })));
const Services = lazy(() => import("@/pages/Client/Services").then((m) => ({ default: m.Services })));
const AboutUs = lazy(() => import("@/pages/Client/InfoPages/AboutUs").then((m) => ({ default: m.AboutUs })));
const TermsOfUse = lazy(() => import("@/pages/Client/InfoPages/TermsOfUse").then((m) => ({ default: m.TermsOfUse })));
const PrivacyPolicy = lazy(() => import("@/pages/Client/InfoPages/PrivacyPolicy").then((m) => ({ default: m.PrivacyPolicy })));
const MedicalDisclaimer = lazy(() => import("@/pages/Client/InfoPages/MedicalDisclaimer").then((m) => ({ default: m.MedicalDisclaimer })));
const GiftCardTerms = lazy(() => import("@/pages/Client/InfoPages/GiftCardTerms").then((m) => ({ default: m.GiftCardTerms })));
const CookiePolicy = lazy(() => import("@/pages/Client/InfoPages/CookiePolicy").then((m) => ({ default: m.CookiePolicy })));
const ProviderTerms = lazy(() => import("@/pages/Client/InfoPages/ProviderTerms"));
const ContactUs = lazy(() => import("@/pages/Client/InfoPages/ContactUs").then((m) => ({ default: m.ContactUs })));
const ForClinics = lazy(() => import("@/pages/Client/ForClinics").then((m) => ({ default: m.ForClinics })));
const InviteFriend = lazy(() => import("@/pages/Client/AccountPages/InviteFriend").then((m) => ({ default: m.InviteFriend })));
const Reviews = lazy(() => import("@/pages/Client/Reviews").then((m) => ({ default: m.Reviews })));
const CheckoutPage = lazy(() => import("./pages/Client/CheckoutPage").then((m) => ({ default: m.CheckoutPage })));
const BookingConfirmation = lazy(() => import("./pages/Client/BookingConfirmation"));
const PaymentResultPage = lazy(() => import("./pages/Client/PaymentResultPage").then((m) => ({ default: m.PaymentResultPage })));
const ManagerCrmCalls = lazy(() => import("@/pages/Admin/ManagerCRM/Calls").then((m) => ({ default: m.Calls })));
const ManagerCrmReports = lazy(() => import("@/pages/Admin/ManagerCRM/Reports").then((m) => ({ default: m.Reports })));
const ManagerCrmAdvertising = lazy(() => import("@/pages/Admin/ManagerCRM/Advertising").then((m) => ({ default: m.Advertising })));
const ManagerCrmAccessControl = lazy(() => import("@/pages/Admin/ManagerCRM/AccessControl").then((m) => ({ default: m.AccessControl })));
const ManagerCrmBenefits = lazy(() => import("@/pages/Admin/ManagerCRM/Benefits").then((m) => ({ default: m.Benefits })));
const ManagerCrmNoShowAlerts = lazy(() => import("@/pages/Admin/ManagerCRM/NoShowAlerts").then((m) => ({ default: m.NoShowAlerts })));
const ManagerCrmClinicStats = lazy(() => import("@/pages/Admin/ManagerCRM/ClinicStats").then((m) => ({ default: m.ClinicStats })));
const LeadsPage = lazy(() => import("./pages/CRM/Leads").then((m) => ({ default: m.LeadsPage })));
const Communication = lazy(() => import("./pages/CRM/Communication").then((m) => ({ default: m.Communication })));
const Analytics = lazy(() => import("./pages/CRM/Analytics").then((m) => ({ default: m.Analytics })));
const Tags = lazy(() => import("./pages/CRM/Tags").then((m) => ({ default: m.Tags })));
const FacebookIntegration = lazy(() => import("./pages/CRM/FacebookIntegration").then((m) => ({ default: m.FacebookIntegration })));
const CrmSettings = lazy(() => import("./pages/CRM/Settings").then((m) => ({ default: m.Settings })));
const NotificationsCrm = lazy(() => import("./pages/CRM/Notifications").then((m) => ({ default: m.Notifications })));
const ClientNotifications = lazy(() => import("@/pages/Client/Notifications").then((m) => ({ default: m.ClientNotifications })));
const SalesAnalyticsDashboard = lazy(() => import("./pages/CRM/SalesAnalyticsDashboard").then((m) => ({ default: m.SalesAnalyticsDashboard })));
const ClinicAnalyticsPage = lazy(() => import("./pages/Admin/ClinicAnalyticsPage"));
const ChangePassword = lazy(() => import("@/pages/Account/ChangePassword").then((m) => ({ default: m.ChangePassword })));
const MessagesPage = lazy(() => import("@/pages/Messages/MessagesPage").then((m) => ({ default: m.MessagesPage })));
const AppointmentCalendar = lazy(() => import("./pages/CRM/AppointmentCalendar").then((m) => ({ default: m.AppointmentCalendar })));
const AdminSuperCalendar = lazy(() => import("./pages/Admin/AdminSuperCalendar").then((m) => ({ default: m.AdminSuperCalendar })));
const Register = lazy(() => import("@/pages/Register/Register").then((m) => ({ default: m.Register })));
const Reports = lazy(() => import("@/pages/Clinic/Reports").then((m) => ({ default: m.Reports })));
const Payments = lazy(() => import("@/pages/Client/AccountPages/Payments").then((m) => ({ default: m.Payments })));
const Settings = lazy(() => import("@/pages/Client/AccountPages/Settings").then((m) => ({ default: m.Settings })));
const CRM = lazy(() => import("./pages/CRM/CRM").then((m) => ({ default: m.CRM })));
const Legal = lazy(() => import("@/pages/Client/InfoPages/InfoPages").then((m) => ({ default: m.Legal })));
const SupportCenter = lazy(() => import("@/pages/Client/InfoPages/InfoPages").then((m) => ({ default: m.SupportCenter })));
const ChatSupport = lazy(() => import("@/pages/Client/InfoPages/InfoPages").then((m) => ({ default: m.ChatSupport })));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword/ResetPassword'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail/VerifyEmail'));

const AuthHeader: React.FC = () => {
  const [currentLang, setCurrentLang] = useState<'en' | 'el'>(
    () => (localStorage.getItem('preferredLang') === 'en' ? 'en' : 'el')
  );

  const handleLanguageSwitch = (lang: 'en' | 'el') => {
    setCurrentLang(lang);
    (window as any).switchLanguage?.(lang);
  };

  return (
    <header className="bg-[#2D3748] border-b border-white/10 sticky top-0 z-[100] shadow-sm">
      <div className="max-w-[1200px] mx-auto px-4 py-3 flex items-center justify-between">
        <Link to="/" className="flex items-center">
          <img src={SiteLogo} alt="BeautyDoctors" width={3724} height={1440} className="h-12 w-auto" />
        </Link>
        <div className="flex items-center rounded-xl overflow-hidden border border-white/10 bg-white/5">
          <button
            onClick={() => handleLanguageSwitch('en')}
            className={`px-3 py-1.5 text-[11px] font-black uppercase tracking-wider transition-all ${
              currentLang === 'en'
                ? 'bg-[#CBFF38] text-black shadow-xs'
                : 'text-gray-400 hover:text-white'
            }`}
            title="Switch to English"
          >
            EN
          </button>
          <div className="w-px h-4 bg-white/10" />
          <button
            onClick={() => handleLanguageSwitch('el')}
            className={`px-3 py-1.5 text-[11px] font-black uppercase tracking-wider transition-all ${
              currentLang === 'el'
                ? 'bg-[#CBFF38] text-black shadow-xs'
                : 'text-gray-400 hover:text-white'
            }`}
            title="Switch to Greek"
          >
            ΕΛ
          </button>
        </div>
      </div>
    </header>
  );
};

/** Returns the correct home path for a given role */
function getRoleHomePath(role?: string): string {
 if (!role) return"/";
 if (role ==="SUPER_ADMIN" || role ==="manager") return"/admin/manager-dashboard";
 if (role ==="admin") return"/admin/dashboard";
 if (role ==="salesperson") return"/crm";
 if (role ==="doctor" || role ==="secretariat") return"/clinic/appointments";
 if (role ==="clinic_owner") return"/clinic/dashboard";
 if (role ==="client") return"/";
 return"/";
}

/** After login: go back to the page she came from (e.g. the booking), else the role home. */
function postLoginTarget(search: string, role?: string): string {
 const redirect = new URLSearchParams(search).get("redirect");
 return isSafeRedirect(redirect) ? redirect : getRoleHomePath(role);
}

const ClinicIndexRedirect: React.FC = () => {
 const user = useSelector((state: RootState) => state.auth.user);
 if (user?.role ==="doctor" || user?.role ==="secretariat") {
 return <Navigate to="/clinic/appointments" replace />;
 }
 return <Navigate to="/clinic/dashboard" replace />;
};

/**
 * Every page opens at the top. Going Back / Forward keeps the position the browser restores,
 * and links to an anchor (#section) are left to the browser.
 * The public search page changes only its query string, so that counts as a new page too.
 */
function ScrollToTop() {
 const { pathname, search, hash } = useLocation();
 const navigationType = useNavigationType();
 const searchKey = pathname.startsWith('/search') ? search : '';
 React.useLayoutEffect(() => {
 if (navigationType === 'POP' || hash) return;
 // 'instant' overrides the global `scroll-behavior: smooth`, which would animate from the old position
 window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
 }, [pathname, searchKey]); // eslint-disable-line react-hooks/exhaustive-deps
 return null;
}

function AppContent() {
 const location = useLocation();
 const navigate = useNavigate();
 const dispatch = useDispatch<AppDispatch>();
 const { isLoading, isRestoringSession, isAuthenticated, user, accessToken } = useSelector(
 (state: RootState) => state.auth
 );
 const [hasRestoredSession, setHasRestoredSession] = useState(false);

 const restoreStartedRef = useRef(false);

 // Update document <title>, meta description, canonical URL, and OpenGraph tags on route change
 useEffect(() => {
 applyRouteMeta(location.pathname, location.search);
 }, [location.pathname, location.search]);

 useEffect(() => {
 // Attempt to restore session once on initial load. React StrictMode in
 // development mounts components twice; guard with a ref so we don't
 // dispatch duplicate restoreSession actions which would trigger two
 // refresh requests.
 if (!restoreStartedRef.current) {
 restoreStartedRef.current = true;
 dispatch(restoreSession()).finally(() => setHasRestoredSession(true));
 }
 }, [dispatch]);

 useEffect(() => {
 if (isAuthenticated) {
 initializeFirebase(dispatch);
 }
 }, [isAuthenticated, dispatch]);

 // Keep bell notifications and chat messages live across ALL pages (and background tabs),
 // playing sounds immediately on incoming notifications or chat messages from others.
 const unreadCount = useSelector((state: RootState) => state.notifications.unreadCount);
 const lastUnreadRef = useRef<number | null>(null);
 // Sound whenever the counter goes up, whichever way the new count arrived (socket, poll, or push).
 // lastUnreadRef stays null until the first baseline count after login, so logging in is silent.
 useEffect(() => {
 if (lastUnreadRef.current === null) return;
 if (unreadCount > lastUnreadRef.current) playNotificationSound();
 lastUnreadRef.current = unreadCount;
 }, [unreadCount]);

 useEffect(() => {
 if (!isAuthenticated || !user?.id) {
 lastUnreadRef.current = null;
 socketService.disconnectNamespace('/notifications');
 socketService.disconnectNamespace('/messages');
 return;
 }

 const notifSocket = socketService.connectNamespace(accessToken || null, '/notifications');
 notifSocket.on('notification', (notification: any) => {
 dispatch(addNotification(notification));
 playNotificationSound();
 const title = notification?.title || 'BeautyDoctors';
 const body = notification?.message || '';
 const link = typeof notification?.data?.link === 'string' && notification.data.link.startsWith('/') ? notification.data.link : undefined;
 if (title || body) {
 toast(
 (t) => (
 <div
 onClick={() => {
 toast.dismiss(t.id);
 if (link) window.location.assign(link);
 }}
 className="cursor-pointer"
 >
 <div className="font-bold text-sm">{title}</div>
 {body && <div className="text-xs text-gray-500 mt-0.5 line-clamp-2">{body}</div>}
 </div>
 ),
 { id: notification?.id || undefined, duration: 6000 },
 );
 if (document.visibilityState !== 'visible') {
 showBrowserNotification(title, body, link, notification?.id);
 }
 }
 });
 notifSocket.on('unread-count', (payload: any) => {
 const next = Number(payload?.count);
 if (!Number.isFinite(next)) return;
 if (lastUnreadRef.current === null) {
 lastUnreadRef.current = next;
 }
 dispatch(setUnreadCount(next));
 });

 const msgSocket = socketService.connectNamespace(accessToken || null, '/messages');
 msgSocket.on('new-message', (message: any) => {
 dispatch(receiveMessage({ ...message, _currentUserId: user.id }));
 if (message?.senderId && String(message.senderId) !== String(user.id)) {
 playMessageSound();
 const senderLabel = `${message?.sender?.firstName || ''} ${message?.sender?.lastName || ''}`.trim() || 'Νέο μήνυμα';
 const preview = String(message?.content || '').slice(0, 120);
 if (document.visibilityState !== 'visible') {
 showBrowserNotification(senderLabel, preview, '/messages', message?.id);
 } else if (!window.location.pathname.startsWith('/messages')) {
 toast(
 (t) => (
 <div
 onClick={() => {
 toast.dismiss(t.id);
 window.location.assign('/messages');
 }}
 className="cursor-pointer"
 >
 <div className="font-bold text-sm">{senderLabel}</div>
 <div className="text-xs text-gray-500 mt-0.5 line-clamp-2">{preview}</div>
 </div>
 ),
 { id: message?.id || undefined, duration: 5000 },
 );
 }
 }
 });
 msgSocket.on('conversation-read', (payload: any) => {
 if (payload?.conversationId && payload?.userId) dispatch(conversationRead(payload));
 });
 msgSocket.on('new-conversation', (conversation: any) => {
 dispatch(newConversation(conversation));
 if (conversation?.createdById && String(conversation.createdById) !== String(user.id)) {
 playMessageSound();
 }
 });

 const check = () => {
 dispatch(fetchUnreadCount())
 .unwrap()
 .then((res: any) => {
 const count = Number(res?.count ?? 0);
 if (lastUnreadRef.current === null) {
 lastUnreadRef.current = count;
 }
 })
 .catch(() => undefined);
 };
 check();
 const timer = window.setInterval(check, 30000);
 document.addEventListener("visibilitychange", check);
 return () => {
 window.clearInterval(timer);
 document.removeEventListener("visibilitychange", check);
 socketService.disconnectNamespace('/notifications');
 socketService.disconnectNamespace('/messages');
 };
 }, [isAuthenticated, user?.id, accessToken, dispatch]);

 // Sync auth state across multiple browser tabs
 useEffect(() => {
   const handleStorageChange = (e: StorageEvent) => {
     // Sessions are httpOnly cookies shared by all tabs; tabs only signal login/logout.
     if (e.key === AUTH_EVENT_KEY && e.newValue) {
       if (e.newValue.startsWith("logout")) {
         dispatch(clearSessionLocally());
       } else if (e.newValue.startsWith("login") && !isAuthenticated) {
         dispatch(restoreSession());
       }
     }
   };
   window.addEventListener("storage", handleStorageChange);
   return () => window.removeEventListener("storage", handleStorageChange);
 }, [dispatch, isAuthenticated]);

  // Android hardware back button handler for Capacitor
  useEffect(() => {
    let backListener: any;
    import('@capacitor/app').then(({ App: CapApp }) => {
      CapApp.addListener('backButton', ({ canGoBack }) => {
        if (window.history.length > 1 && canGoBack) {
          window.history.back();
        } else {
          CapApp.exitApp();
        }
      }).then(listener => {
        backListener = listener;
      });
    }).catch(() => {});

    return () => {
      if (backListener && typeof backListener.remove === 'function') {
        backListener.remove();
      }
    };
  }, []);

 // Role-aware redirect after session restore or login
 useEffect(() => {
 if (
 hasRestoredSession &&
 isAuthenticated &&
 !isLoading &&
 (location.pathname ==="/login" || location.pathname ==="/register" || location.pathname ==="/")
 ) {
 // Came from a page (treatment, booking) through login OR registration: go back there.
 const back = new URLSearchParams(location.search).get("redirect");
 if (location.pathname !=="/" && isSafeRedirect(back)) {
 navigate(back, { replace: true });
 return;
 }
 if (user?.role ==="SUPER_ADMIN" || user?.role ==="manager") {
 navigate("/admin/manager-dashboard", { replace: true });
 } else if (user?.role ==="admin") {
 navigate("/admin/dashboard", { replace: true });
 } else if (user?.role ==="salesperson") {
 navigate("/crm", { replace: true });
 } else if (user?.role ==="doctor" || user?.role ==="secretariat") {
 navigate("/clinic/appointments", { replace: true });
 } else if (user?.role ==="clinic_owner") {
 navigate("/clinic/dashboard", { replace: true });
 } else if (user?.role ==="client") {
 navigate("/", { replace: true });
 }
 }
 }, [isAuthenticated, isLoading, location.pathname, location.search, navigate, hasRestoredSession, user?.role]);

 // Show loader ONLY until initial session restoration finishes.
 // Do NOT gate on `isLoading`, because login/register/profile actions set `isLoading = true`
 // and unmounting <Routes> wipes component state (e.g. Register's confirmation screen and Login's errors/2FA).
 if (!hasRestoredSession || isRestoringSession) {
 return (
 <div className="flex justify-center items-center min-h-screen bg-gray-100">
 <div className="size-12 border-4 border-t-4 border-[#2D3748] border-t-transparent rounded-full animate-spin"></div>
 </div>
 );
 }

 const isAuthPage =
 location.pathname ==="/login" ||
 location.pathname ==="/register" ||
 location.pathname ==="/forgot-password" ||
 location.pathname ==="/reset-password" ||
 location.pathname ==="/set-password" ||
 location.pathname ==="/verify-email";

 // Staff panels: admin, CRM and the clinic portal (public clinic pages are /clinic/<id>).
 const CLINIC_PORTAL_PAGES = ["analytics","appointments","availability","availability-settings","calendar","clients","dashboard","diary","execution","my-notifications","notifications","patients","profile","reports","reviews","services","settings","staff"];
 const pathParts = location.pathname.split("/").filter(Boolean);
 const isPanelPage =
 pathParts[0] ==="admin" ||
 pathParts[0] ==="crm" ||
 (pathParts[0] ==="clinic" && (pathParts.length === 1 || CLINIC_PORTAL_PAGES.includes(pathParts[1])));

 return (
 <div className="App">
 {isAuthPage ? (
 <AuthHeader />
 ) : (
 <Header />
 )}
 <main>
 <Suspense fallback={<PageLoader />}>
 <Routes>
 <Route path="/" element={<ClientLayout><HomePage /></ClientLayout>} />
 <Route path="/booking" element={<ClientLayout><Booking /></ClientLayout>} />
 {/* Old static mock page (fake reviews and prices): send visitors to the real search. */}
 <Route path="/clinicpage" element={<Navigate to="/search" replace />} />
 <Route
 path="/login"
 element={
 !isAuthenticated ? (
 <Login />
 ) : (
 <Navigate to={postLoginTarget(location.search, user?.role)} replace />
 )
 }
 />
 <Route
 path="/verify-email"
 element={
 <Suspense fallback={<div>Loading...</div>}>
 <VerifyEmail />
 </Suspense>
 }
 />
 <Route
 path="/forgot-password"
 element={
 !isAuthenticated ? (
 <Suspense fallback={<div>Loading...</div>}>
 <ForgotPassword />
 </Suspense>
 ) : (
 <Navigate to={getRoleHomePath(user?.role)} replace />
 )
 }
 />
 {/* Always shown, even if another account is logged in on this browser */}
 <Route
 path="/set-password"
 element={
 <Suspense fallback={<div>Loading...</div>}>
 <ResetPassword />
 </Suspense>
 }
 />
 <Route
 path="/reset-password"
 element={
 !isAuthenticated ? (
 <Suspense fallback={<div>Loading...</div>}>
 <ResetPassword />
 </Suspense>
 ) : (
 <Navigate to={getRoleHomePath(user?.role)} replace />
 )
 }
 />
 <Route
 path="/register"
 element={
 !isAuthenticated ? (
 <Register />
 ) : (
 <Navigate to={postLoginTarget(location.search, user?.role)} replace />
 )
 }
 />


 {/* Client Routes - Public clinic browsing */}
 <Route path="/search" element={<ClientLayout><Search /></ClientLayout>} />
 <Route path="/clinic/:id" element={<ClientLayout><ClinicDetails /></ClientLayout>} />
 <Route path="/treatment/:id" element={<ClientLayout><TreatmentDetails /></ClientLayout>} />
 <Route path="/blog" element={<ClientLayout><Blog /></ClientLayout>} />
 <Route path="/articles" element={<ClientLayout><Blog /></ClientLayout>} />
 <Route path="/blog/:slug" element={<ClientLayout><BlogPost /></ClientLayout>} />
 <Route path="/articles/:slug" element={<ClientLayout><BlogPost /></ClientLayout>} />
 <Route path="/treatments" element={<ClientLayout><Treatments /></ClientLayout>} />
 <Route path="/services" element={<ClientLayout><Services /></ClientLayout>} />
 <Route path="/for-clinics" element={<ClientLayout><ForClinics /></ClientLayout>} />
 <Route path="/partners" element={<ClientLayout><ForClinics /></ClientLayout>} />

 {/* Protected booking route - requires login */}
 <Route
 path="/appointment/booking"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <AppointmentBooking />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/appointments"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <Appointments />
 </ClientLayout>
 </ProtectedLayout>
 }
 />

 <Route
 path="/history"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <History />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/reviews"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <Reviews />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/my-account"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <MyAccount />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/notifications"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <ClientNotifications />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/personal-details"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <PersonalDetails />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/payments"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <Payments />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/gift-card"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <GiftCard />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/about"
 element={<ClientLayout><AboutUs /></ClientLayout>}
 />
 <Route
 path="/about-us"
 element={<ClientLayout><AboutUs /></ClientLayout>}
 />
 <Route
 path="/terms"
 element={<ClientLayout><TermsOfUse /></ClientLayout>}
 />
 <Route
 path="/terms-of-use"
 element={<ClientLayout><TermsOfUse /></ClientLayout>}
 />
 <Route
 path="/privacy-policy"
 element={<ClientLayout><PrivacyPolicy /></ClientLayout>}
 />
 <Route
 path="/medical-disclaimer"
 element={<ClientLayout><MedicalDisclaimer /></ClientLayout>}
 />
 <Route
 path="/gift-card-terms"
 element={<ClientLayout><GiftCardTerms /></ClientLayout>}
 />
 <Route
 path="/provider-terms"
 element={<ClientLayout><ProviderTerms /></ClientLayout>}
 />
 <Route
 path="/cookie-policy"
 element={<ClientLayout><CookiePolicy /></ClientLayout>}
 />
 <Route
 path="/legal"
 element={<ClientLayout><TermsOfUse /></ClientLayout>}
 />
 <Route
 path="/support"
 element={<ClientLayout><SupportCenter /></ClientLayout>}
 />
 <Route
 path="/contact"
 element={<ClientLayout><ContactUs /></ClientLayout>}
 />
 {/* <Route
 path="/chat"
 element={<ClientLayout><ChatSupport /></ClientLayout>}
 /> */}
 <Route
 path="/checkout"
 element={
 <ProtectedLayout allowedRoles={["client","salesperson","manager","admin","clinic_owner","SUPER_ADMIN"]}>
 <CheckoutPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="/booking-confirmation"
 element={
 <ProtectedLayout allowedRoles={["client","salesperson","manager","admin","clinic_owner","SUPER_ADMIN"]}>
 <BookingConfirmation />
 </ProtectedLayout>
 }
 />
 {/* Viva Wallet Payment Result Pages - must be PUBLIC so Viva can redirect here */}
 <Route path="/payment/success" element={<PaymentResultPage />} />
 <Route path="/payment/failure" element={<PaymentResultPage />} />
 <Route
 path="/invite-friend"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <InviteFriend />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/settings"
 element={
 <ProtectedLayout allowedRoles={["client"]}>
 <ClientLayout>
 <Settings />
 </ClientLayout>
 </ProtectedLayout>
 }
 />
 {/* Clinic Routes - New Comprehensive Implementation */}
 <Route
 path="/clinic"
 element={
 <ProtectedLayout
 allowedRoles={["clinic_owner","doctor","secretariat",
 ]}
 >
 <ClinicLayout />
 </ProtectedLayout>
 }
 >
 <Route
 index
 element={<ClinicIndexRedirect />}
 />
 <Route path="dashboard" element={<ClinicDashboard />} />
 <Route path="profile" element={<ClinicProfile />} />
 <Route path="appointments" element={<AppointmentsPage />} />
 <Route
 path="services"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","secretariat","doctor"]}>
 <ServicesPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="availability-settings"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","secretariat"]}>
 <AvailabilityPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="analytics"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner"]}>
 <AnalyticsPage />
 </ProtectedLayout>
 }
 />
 <Route path="clients" element={<ClientsPage />} />
 {/* Legacy / guessed clinic links */}
 <Route path="patients" element={<Navigate to="/clinic/clients" replace />} />
 <Route path="calendar" element={<Navigate to="/clinic/diary" replace />} />
 <Route path="*" element={<NotFound homePath="/clinic" />} />
 <Route
 path="reviews"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","secretariat"]}>
 <ReviewsPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="notifications"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","secretariat"]}>
 <NotificationsPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="my-notifications"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","doctor","secretariat"]}>
 <NotificationsCrm />
 </ProtectedLayout>
 }
 />
 <Route
 path="settings"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner"]}>
 <SettingsPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="google-calendar"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","doctor","secretariat"]}>
 <GoogleCalendarPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="diary"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","doctor","secretariat"]}>
 <Diary />
 </ProtectedLayout>
 }
 />
 <Route
 path="messages"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","doctor","secretariat"]}>
 <MessagesPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="sales-diary"
 element={
 <ProtectedLayout allowedRoles={["manager","admin","salesperson"]}>
 <SalesDiaryPage />
 </ProtectedLayout>
 }
 />
 <Route
 path="availability"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner"]}>
 <Availability />
 </ProtectedLayout>
 }
 />
 <Route
 path="execution"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner"]}>
 <Execution />
 </ProtectedLayout>
 }
 />
 <Route
 path="reports"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner"]}>
 <Reports />
 </ProtectedLayout>
 }
 />
 <Route
 path="staff"
 element={
 <ProtectedLayout allowedRoles={["clinic_owner","admin"]}>
 <StaffPage />
 </ProtectedLayout>
 }
 />
 </Route>

 {/* CRM Routes */}
 <Route
 path="/crm/customers"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <Customers />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 {/* One Lost Leads page (QA Y12): the old Archive page redirects there */}
 <Route path="/crm/archive" element={<Navigate to="/crm/lost-leads" replace />} />
 <Route
 path="/crm/customer/:id"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <CustomerDetails />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/tasks"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <Tasks />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/leads"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <LeadsPage />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/lost-leads"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <LostLeadsPage />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/actions"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <Actions />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/calendar"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <AppointmentCalendar />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/repeat-management"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <RepeatManagement />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <CRM />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/diary"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <SalesDiaryPage />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/notifications"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <NotificationsCrm />
 </AdminLayout>
 </ProtectedLayout>
 }
 />

 <Route
 path="/crm/communication"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <Communication />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/analytics"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <Analytics />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/sales-analytics"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <SalesAnalyticsDashboard />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/clinic-analytics"
 element={
 <ProtectedLayout allowedRoles={["manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <ClinicAnalyticsPage />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/tag"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <Tags />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/facebook-integration"
 element={
 <ProtectedLayout allowedRoles={["manager","SUPER_ADMIN"]}>
 <AdminLayout>
 <FacebookIntegration />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/crm/settings"
 element={
 <ProtectedLayout allowedRoles={["salesperson","manager","admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <CrmSettings />
 </AdminLayout>
 </ProtectedLayout>
 }
 />


 {/* Admin Routes */}
 <Route
 path="/admin/dashboard"
 element={
 <ProtectedLayout allowedRoles={["admin"]}>
 <AdminLayout>
 <AdminDashboard />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/reviews"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <ReviewModeration />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/treatments"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminTherapyCatalog />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/super-calendar"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminSuperCalendar />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/manager-dashboard"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <ManagerDashboard />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/manager-crm/calls"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <ManagerCrmCalls />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/manager-crm/reports"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <ManagerCrmReports />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/manager-crm/advertising"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <ManagerCrmAdvertising />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/manager-crm/access"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <ManagerCrmAccessControl />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/manager-crm/benefits"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <ManagerCrmBenefits />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/manager-crm/no-show-alerts"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <ManagerCrmNoShowAlerts />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/manager-crm/clinic-stats"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <ManagerCrmClinicStats />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/broadcast"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin","manager"]}>
 <AdminLayout>
 <BroadcastPage />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/contact-messages"
 element={
 <ProtectedLayout allowedRoles={["SUPER_ADMIN","admin"]}>
 <AdminLayout>
 <ContactMessages />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/users"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminUsers />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/clinics"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminClinics />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 {/* Loyalty lives on the "Loyalty & Wallet" page; the old tier editor was backed by mock data */}
 <Route path="/admin/loyalty" element={<Navigate to="/admin/wallet" replace />} />
 <Route path="/admin/loyalty-management" element={<Navigate to="/admin/wallet" replace />} />
 <Route
 path="/admin/monitor"
 element={
 <ProtectedLayout allowedRoles={["admin"]}>
 <AdminLayout>
 <Monitor />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/wallet"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminWallet />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/payments"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminPayments />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/gift-cards"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminGiftCards />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/reviews"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <ReviewModeration />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/blog"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminBlogManagement />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/account-invitations"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN"]}>
 <AdminLayout>
 <AccountInvitations />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/notification-settings"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminNotificationSettings />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/integrations"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminIntegrations />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/messages"
 element={
 <ProtectedLayout allowedRoles={["client","salesperson","manager","admin","clinic_owner","doctor","secretariat","SUPER_ADMIN"]}>
 {user?.role ==="client" ? (
 <ClientLayout>
 <MessagesPage />
 </ClientLayout>
 ) : (
 <AdminLayout>
 <MessagesPage />
 </AdminLayout>
 )}
 </ProtectedLayout>
 }
 />
 <Route
 path="/change-password"
 element={
 <ProtectedLayout allowedRoles={["client","salesperson","manager","admin","clinic_owner","doctor","secretariat","SUPER_ADMIN"]}>
 {user?.role ==="client" ? (
 <ClientLayout>
 <ChangePassword />
 </ClientLayout>
 ) : (
 <AdminLayout>
 <ChangePassword />
 </AdminLayout>
 )}
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/audit-logs"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <AdminAuditLogs />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 <Route
 path="/admin/system-lists"
 element={
 <ProtectedLayout allowedRoles={["admin","SUPER_ADMIN","manager"]}>
 <AdminLayout>
 <SystemLists />
 </AdminLayout>
 </ProtectedLayout>
 }
 />
 {/* Unknown routes: friendly Greek/English 404 instead of a blank page */}
 <Route path="*" element={<NotFound />} />
 </Routes>
 </Suspense>
 </main>
 {/* The public website footer has no place inside the staff panels. */}
 {!isAuthPage && !isPanelPage && (
 <Footer />
 )}
 </div>
 );
}

function App() {
 return (
 <Provider store={store}>
 <Toaster position="top-right" reverseOrder={false} containerStyle={{ zIndex: 999999 }} />
 <ConfirmDialogHost />
 <GlobalDialer />
 <Router>
 <ScrollToTop />
 <SystemGate>
 <AppContent />
 </SystemGate>
 </Router>
 </Provider>
 );
}

export default App;
