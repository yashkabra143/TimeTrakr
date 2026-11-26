import { Switch, Route, Redirect, useLocation } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { Analytics } from "@vercel/analytics/react";
import Layout from "@/components/layout";
import { useAuthStore } from "@/stores/auth-store";
import { useEffect, lazy, Suspense } from "react";

// Pages load on demand so the first visit doesn't download every page (and the PDF/3D libraries).
const Dashboard = lazy(() => import("@/pages/dashboard"));
const Profile = lazy(() => import("@/pages/profile"));
const QuickEntry = lazy(() => import("@/pages/quick-entry"));
const Weekly = lazy(() => import("@/pages/weekly"));
const Entries = lazy(() => import("@/pages/entries"));
const History = lazy(() => import("@/pages/history"));
const Settings = lazy(() => import("@/pages/settings"));
const TaxPage = lazy(() => import("@/pages/tax"));
const Billing = lazy(() => import("@/pages/billing"));
const NotFound = lazy(() => import("@/pages/not-found"));
const Login = lazy(() => import("@/pages/login"));
const Register = lazy(() => import("@/pages/register"));
const LandingPage = lazy(() => import("@/pages/landing"));
const Privacy = lazy(() => import("@/pages/privacy"));
const Terms = lazy(() => import("@/pages/terms"));

function PageFallback() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center" role="status" aria-label="Loading page">
      <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

// Protected route wrapper
function ProtectedRoute({ component: Component }: { component: React.ComponentType }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  if (!isAuthenticated) {
    return <Redirect to="/login" />;
  }

  return (
    <Layout>
      {/* Inside the layout, so the sidebar stays put while a page loads. */}
      <Suspense fallback={<PageFallback />}>
        <Component />
      </Suspense>
    </Layout>
  );
}

function App() {
  const isLoading = useAuthStore((state) => state.isLoading);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const initialize = useAuthStore((state) => state.initialize);
  const [location] = useLocation();

  // Initialize auth state on mount
  useEffect(() => {
    initialize();
  }, [initialize]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<PageFallback />}>
      <Switch>
        {/* Auth routes - redirect to dashboard if already authenticated */}
        <Route path="/login">
          {isAuthenticated ? <Redirect to="/" /> : <Login />}
        </Route>
        <Route path="/register">
          {isAuthenticated ? <Redirect to="/" /> : <Register />}
        </Route>

        {/* "/" — always landing page */}
        <Route path="/">
          {isAuthenticated ? <Redirect to="/dashboard" /> : <LandingPage />}
        </Route>

        {/* Public legal pages */}
        <Route path="/privacy"><Privacy /></Route>
        <Route path="/terms"><Terms /></Route>

        {/* App routes — require auth */}
        <Route path="/dashboard">
          <ProtectedRoute component={Dashboard} />
        </Route>
        <Route path="/quick-entry">
          <ProtectedRoute component={QuickEntry} />
        </Route>
        <Route path="/weekly">
          <ProtectedRoute component={Weekly} />
        </Route>
        <Route path="/entries">
          <ProtectedRoute component={Entries} />
        </Route>
        <Route path="/history">
          <ProtectedRoute component={History} />
        </Route>
        <Route path="/settings">
          <ProtectedRoute component={Settings} />
        </Route>
        <Route path="/profile">
          <ProtectedRoute component={Profile} />
        </Route>
        <Route path="/tax">
          <ProtectedRoute component={TaxPage} />
        </Route>
        <Route path="/billing">
          <ProtectedRoute component={Billing} />
        </Route>

        {/* 404 route */}
        <Route path="/:rest*">
          {isAuthenticated ? (
            <Layout>
              <Suspense fallback={<PageFallback />}>
                <NotFound />
              </Suspense>
            </Layout>
          ) : (
            <Redirect to="/login" />
          )}
        </Route>
      </Switch>
      </Suspense>
      <Toaster />
      <Analytics />
    </QueryClientProvider>
  );
}

export default App;
