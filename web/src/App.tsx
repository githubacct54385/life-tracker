import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import { DashboardPage } from "./pages/dashboard/DashboardPage";
import { useNavKind } from "./nav/useNavKind";
import { MorePage } from "./pages/MorePage";
import { GivingPage } from "./pages/giving/GivingPage";
import { LogGiftPage } from "./pages/giving/LogGiftPage";
import { SpecialContributionsPage } from "./pages/giving/SpecialContributionsPage";
import { CarPage } from "./pages/car/CarPage";
import { ImportMileagePage } from "./pages/car/ImportMileagePage";
import { LogOdometerPage } from "./pages/car/LogOdometerPage";
import { HealthPage } from "./pages/health/HealthPage";
import { LogWorkoutPage } from "./pages/health/LogWorkoutPage";
import { MaintenancePage } from "./pages/car/MaintenancePage";
import { GroceriesPage } from "./pages/groceries/GroceriesPage";
import { SettingsPage } from "./settings/SettingsPage";
import { AdminPage } from "./settings/AdminPage";
import { ShellGate } from "./pages/auth/ShellGate";
import { LoginPage } from "./pages/auth/LoginPage";
import { DataDeletedPage } from "./pages/auth/DataDeletedPage";
import { PrivacyPage } from "./pages/auth/PrivacyPage";
import { RequestAccessPage } from "./pages/auth/RequestAccessPage";
import { NoAccessPage } from "./pages/auth/NoAccessPage";
import { Skeleton } from "./ui/Skeleton";
import { useDemoMode } from "./ui/demoNote";

// The two pages that draw a chart load their code only when opened, so the chart library stays out of the first screen (OPS-13).
const LogWeightPage = lazy(() => import("./pages/health/LogWeightPage").then((m) => ({ default: m.LogWeightPage })));
// The Apple Health import loads its code only when opened (HLT-03), so the ZIP reader stays out of the first screen.
const ImportHealthPage = lazy(() => import("./pages/health/ImportHealthPage").then((m) => ({ default: m.ImportHealthPage })));
// The Homework screens load when they are opened, so they stay out of the first screen (OPS-10 budget).
const HomeworkPage = lazy(() => import("./pages/homework/HomeworkPage").then((m) => ({ default: m.HomeworkPage })));
const NewPlanPage = lazy(() => import("./pages/homework/NewPlanPage").then((m) => ({ default: m.NewPlanPage })));
const CopyPlanPage = lazy(() => import("./pages/homework/CopyPlanPage").then((m) => ({ default: m.CopyPlanPage })));
const PlanPage = lazy(() => import("./pages/homework/PlanPage").then((m) => ({ default: m.PlanPage })));
const MileageStatsPage = lazy(() => import("./pages/car/MileageStatsPage").then((m) => ({ default: m.MileageStatsPage })));

// More exists only where Settings is hidden inside it (phone and tablet). On desktop Settings is in the sidebar.
function More() {
  return useNavKind() === "sidebar" ? <Navigate to="/settings" replace /> : <MorePage />;
}

/**
 * Every page of the app. Inside the demo (SET-10) the same routes are used, so the demo shows the real screens, but only Home, Giving, Health
 * and Car are offered: the sign-in pages, Settings, Admin, Groceries, More and the mileage import are not part of the demo, and their addresses
 * lead back to its Home screen.
 */
export function App() {
  const demo = useDemoMode();
  return (
    <Routes>
      {/* What a signed-out person sees: no navigation, no data, no calls to the API (SET-07). */}
      {!demo && <Route path="login" element={<LoginPage />} />}
      {!demo && <Route path="no-access" element={<NoAccessPage />} />}
      {!demo && <Route path="request-access" element={<RequestAccessPage />} />}
      {!demo && <Route path="data-deleted" element={<DataDeletedPage />} />}
      {!demo && <Route path="privacy" element={<PrivacyPage />} />}
      {/* The app frame. At the main address it shows the public homepage to a visitor instead (SET-10). */}
      <Route element={<ShellGate />}>
        <Route index element={<DashboardPage />} />
        <Route path="giving" element={<GivingPage />} />
        <Route path="giving/log" element={<LogGiftPage />} />
        <Route path="giving/special" element={<SpecialContributionsPage />} />
        <Route path="health" element={<HealthPage />} />
        <Route path="health/weight" element={<Suspense fallback={<Skeleton lines={4} />}><LogWeightPage /></Suspense>} />
        <Route path="health/workouts" element={<LogWorkoutPage />} />
        {!demo && <Route path="health/import" element={<Suspense fallback={<Skeleton lines={4} />}><ImportHealthPage /></Suspense>} />}
        <Route path="car" element={<CarPage />} />
        <Route path="car/log" element={<LogOdometerPage />} />
        <Route path="car/maintenance" element={<MaintenancePage />} />
        <Route path="car/stats" element={<Suspense fallback={<Skeleton lines={4} />}><MileageStatsPage /></Suspense>} />
        {!demo && <Route path="car/import" element={<ImportMileagePage />} />}
        <Route path="homework" element={<Suspense fallback={<Skeleton lines={4} />}><HomeworkPage /></Suspense>} />
        <Route path="homework/new" element={<Suspense fallback={<Skeleton lines={4} />}><NewPlanPage /></Suspense>} />
        <Route path="homework/:id/copy" element={<Suspense fallback={<Skeleton lines={4} />}><CopyPlanPage /></Suspense>} />
        <Route path="homework/:id" element={<Suspense fallback={<Skeleton lines={4} />}><PlanPage /></Suspense>} />
        {!demo && <Route path="groceries" element={<GroceriesPage />} />}
        {!demo && <Route path="more" element={<More />} />}
        {!demo && <Route path="settings" element={<SettingsPage />} />}
        {!demo && <Route path="settings/admin" element={<AdminPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
