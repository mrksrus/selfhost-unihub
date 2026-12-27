import ModuleGuard from '@/components/modules/ModuleGuard';

import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { lazy, Suspense } from "react";
import { SessionQueryProvider } from "@/components/SessionQueryProvider";
import { useAuth } from "@/contexts/useAuth";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { AppLockProvider } from "@/contexts/AppLockProvider";
import AppLayout from "@/components/layout/AppLayout";
import InstallPrompt from "@/components/pwa/InstallPrompt";
import { StartingScreen } from "@/components/ui/page-states";
// Not split off: it is the first page of every start.
import StartRedirect from "./pages/StartRedirect";
import { lastStartPath } from "@/lib/start-phase";
// By path, so the open page's code is asked for now and not after the session check.
const pageCode = {
  "/auth": () => import("./pages/Auth"),
  "/dashboard": () => import("./pages/Dashboard"),
  "/contacts": () => import("./pages/Contacts"),
  "/calendar": () => import("./pages/CalendarPage"),
  "/mail": () => import("./pages/MailPage"),
  "/todo": () => import("./pages/TodoPage"),
  "/settings": () => import("./pages/Settings"),
  "/admin/users": () => import("./pages/AdminUsers"),
  "/recordings": () => import("./pages/Recordings"),
  "/music": () => import("./pages/Music"),
  "/chat": () => import("./pages/ChatPage"),
  "/call": () => import("./pages/CallPage"),
  "/more": () => import("./pages/More"),
  "/admin/settings": () => import("./pages/AdminSettings"),
  "/admin/policies": () => import("./pages/AdminPolicies"),
  "/admin/backups": () => import("./pages/AdminBackups"),
  "/admin/microsoft": () => import("./pages/AdminProviderRegistration"),
  "/admin/google": () => import("./pages/AdminProviderRegistration"),
  "/admin/server-mail": () => import("./pages/AdminServerMail"),
  "/admin/smime": () => import("./pages/AdminSmime"),
  "/admin/security": () => import("./pages/AdminSecurity"),
  "/admin/logs": () => import("./pages/AdminLogs"),
  "/admin/groups": () => import("./pages/AdminGroups"),
  "/admin/address-books": () => import("./pages/AdminAddressBooks"),
  "/admin/calendars": () => import("./pages/AdminCalendars"),
  "/groups": () => import("./pages/MyGroupsPage"),
  "/invite": () => import("./pages/InviteAccept"),
  "/reset-password": () => import("./pages/ResetPassword"),
  "/ai/connect": () => import("./pages/AiConnect"),
  "/share": () => import("./pages/SharePage"),
  "/help": () => import("./pages/HelpPage"),
};
void (pageCode as Record<string, () => Promise<unknown>>)[location.pathname === "/" ? lastStartPath() ?? "" : location.pathname]?.();
const Auth = lazy(pageCode["/auth"]);
const Dashboard = lazy(pageCode["/dashboard"]);
const Contacts = lazy(pageCode["/contacts"]);
const CalendarPage = lazy(pageCode["/calendar"]);
const MailPage = lazy(pageCode["/mail"]);
const TodoPage = lazy(pageCode["/todo"]);
const Settings = lazy(pageCode["/settings"]);
const AdminUsers = lazy(pageCode["/admin/users"]);
const Recordings = lazy(pageCode["/recordings"]);
const Music = lazy(pageCode["/music"]);
const ChatPage = lazy(pageCode["/chat"]);
const CallPage = lazy(pageCode["/call"]);
const More = lazy(pageCode["/more"]);
const AdminSettings = lazy(pageCode["/admin/settings"]);
const AdminPolicies = lazy(pageCode["/admin/policies"]);
const AdminBackups = lazy(pageCode["/admin/backups"]);
const AdminProviderRegistration = lazy(pageCode["/admin/microsoft"]);
const AdminServerMail = lazy(pageCode["/admin/server-mail"]);
const AdminSmime = lazy(pageCode["/admin/smime"]);
const AdminSecurity = lazy(pageCode["/admin/security"]);
const AdminLogs = lazy(pageCode["/admin/logs"]);
const AdminGroups = lazy(pageCode["/admin/groups"]);
const AdminAddressBooks = lazy(pageCode["/admin/address-books"]);
const AdminCalendars = lazy(pageCode["/admin/calendars"]);
const MyGroupsPage = lazy(pageCode["/groups"]);
const InviteAccept = lazy(pageCode["/invite"]);
const ResetPassword = lazy(pageCode["/reset-password"]);
const AiConnect = lazy(pageCode["/ai/connect"]);
const SharePage = lazy(pageCode["/share"]);
const HelpPage = lazy(pageCode["/help"]);
const NotFound = lazy(() => import("./pages/NotFound"));
const AdminUserDetail = lazy(() => import("./pages/AdminUserDetail"));
const GroupPage = lazy(() => import("./pages/GroupPage"));

const AuthenticatedApp = () => {
  const { user, session, isOffline, start } = useAuth();
  return (
    <SessionQueryProvider key={user?.id ?? "signed-out"} liveUpdates={!!user && !!session && !isOffline} privateSession={!!user}
      start={start && start.user.id === user?.id ? start : null}>
      {/* Keyed by the account through SessionQueryProvider: the lock state never crosses sessions. */}
      <AppLockProvider>
      <TooltipProvider>
        <Toaster />
        <BrowserRouter>
          {/* Later pages load in a transition, which keeps the current page meanwhile:
              this shows only while the first page loads. */}
          <Suspense fallback={<StartingScreen />}>
          <Routes>
            <Route path="/auth" element={<Auth />} />
            {/* A setup link: public, its token in the fragment. */}
            <Route path="/invite" element={<InviteAccept />} />
            {/* The link of a "Forgot password?" mail: public, its token in the fragment. */}
            <Route path="/reset-password" element={<ResetPassword />} />
            {/* Where an AI client sends the person to allow it in: alone, and it asks for the sign-in itself. */}
            <Route path="/ai/connect" element={<AiConnect />} />
            {/* The call alone, outside the shell and its lock screen. */}
            <Route path="/call" element={<CallPage />} />
            <Route element={<AppLayout />}>
              <Route path="/" element={<StartRedirect />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/contacts" element={<ModuleGuard id="contacts"><Contacts /></ModuleGuard>} />
              <Route path="/calendar" element={<ModuleGuard id="calendar"><CalendarPage /></ModuleGuard>} />
              <Route path="/todo" element={<ModuleGuard id="calendar"><TodoPage /></ModuleGuard>} />
              <Route path="/mail" element={<ModuleGuard id="mail"><MailPage /></ModuleGuard>} />
              <Route path="/recordings" element={<ModuleGuard id="recordings"><Recordings /></ModuleGuard>} />
              <Route path="/music" element={<ModuleGuard id="recordings" page="music"><Music /></ModuleGuard>} />
              <Route path="/chat" element={<ModuleGuard id="chat"><ChatPage /></ModuleGuard>} />
              <Route path="/more" element={<More />} />
              <Route path="/share" element={<SharePage />} />
              {/* Readable without signing in: the layout shows it alone then. */}
              <Route path="/help/:id?" element={<HelpPage />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/admin/users" element={<AdminUsers />} />
              <Route path="/admin/users/:id" element={<AdminUserDetail />} />
              <Route path="/admin/groups" element={<AdminGroups />} />
              <Route path="/admin/address-books" element={<AdminAddressBooks />} />
              <Route path="/admin/calendars" element={<AdminCalendars />} />
              <Route path="/admin/groups/:id" element={<GroupPage admin />} />
              <Route path="/groups" element={<MyGroupsPage />} />
              <Route path="/groups/:id" element={<GroupPage />} />
              <Route path="/admin/settings" element={<AdminSettings />} />
              <Route path="/admin/policies" element={<AdminPolicies />} />
              <Route path="/admin/backups" element={<AdminBackups />} />
              <Route path="/admin/instance-backup" element={<Navigate to="/admin/backups" replace />} />
              <Route path="/admin/microsoft" element={<AdminProviderRegistration provider="microsoft" />} />
              <Route path="/admin/google" element={<AdminProviderRegistration provider="google" />} />
              <Route path="/admin/server-mail" element={<AdminServerMail />} />
              <Route path="/admin/smime" element={<AdminSmime />} />
              <Route path="/admin/security" element={<AdminSecurity />} />
              <Route path="/admin/logs" element={<AdminLogs />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          <InstallPrompt />
        </BrowserRouter>
      </TooltipProvider>
      </AppLockProvider>
    </SessionQueryProvider>
  );
};

const App = () => <ThemeProvider><AuthProvider><AuthenticatedApp /></AuthProvider></ThemeProvider>;

export default App;
