import ModuleGuard from '@/components/modules/ModuleGuard';

import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { lazy, Suspense } from "react";
import { SessionQueryProvider } from "@/components/SessionQueryProvider";
import { useAuth } from "@/contexts/useAuth";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { AppLockProvider } from "@/contexts/AppLockProvider";
import AppLayout from "@/components/layout/AppLayout";
import InstallPrompt from "@/components/pwa/InstallPrompt";
import { StartingScreen } from "@/components/ui/page-states";
// Not split off: it is the first page of every start.
import StartRedirect from "./pages/StartRedirect";
const Auth = lazy(() => import("./pages/Auth"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Contacts = lazy(() => import("./pages/Contacts"));
const CalendarPage = lazy(() => import("./pages/CalendarPage"));
const MailPage = lazy(() => import("./pages/MailPage"));
const TodoPage = lazy(() => import("./pages/TodoPage"));
const Settings = lazy(() => import("./pages/Settings"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Recordings = lazy(() => import("./pages/Recordings"));
const Music = lazy(() => import("./pages/Music"));
const ChatPage = lazy(() => import("./pages/ChatPage"));
const CallPage = lazy(() => import("./pages/CallPage"));
const More = lazy(() => import("./pages/More"));
const AdminSettings = lazy(() => import("./pages/AdminSettings"));
const AdminPolicies = lazy(() => import("./pages/AdminPolicies"));
const AdminInstanceBackup = lazy(() => import("./pages/AdminInstanceBackup"));
const AdminMicrosoft = lazy(() => import("./pages/AdminMicrosoft"));
const AdminUserDetail = lazy(() => import("./pages/AdminUserDetail"));
const AdminGroups = lazy(() => import("./pages/AdminGroups"));
const AdminAddressBooks = lazy(() => import("./pages/AdminAddressBooks"));
const AdminCalendars = lazy(() => import("./pages/AdminCalendars"));
const GroupPage = lazy(() => import("./pages/GroupPage"));
const MyGroupsPage = lazy(() => import("./pages/MyGroupsPage"));
const InviteAccept = lazy(() => import("./pages/InviteAccept"));

const AuthenticatedApp = () => {
  const { user, session, isOffline } = useAuth();
  return (
    <SessionQueryProvider key={user?.id ?? "signed-out"} liveUpdates={!!user && !!session && !isOffline} privateSession={!!user}>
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
              <Route path="/admin/instance-backup" element={<AdminInstanceBackup />} />
              <Route path="/admin/microsoft" element={<AdminMicrosoft />} />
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
