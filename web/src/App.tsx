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

// The two pages that draw a chart load their code only when opened, so the chart library stays out of the first screen (OPS-13).
const LogWeightPage = lazy(() => import("./pages/health/LogWeightPage").then((m) => ({ default: m.LogWeightPage })));
const MileageStatsPage = lazy(() => import("./pages/car/MileageStatsPage").then((m) => ({ default: m.MileageStatsPage })));

// More exists only where Settings is hidden inside it (phone and tablet). On desktop Settings is in the sidebar.
function More() {
  return useNavKind() === "sidebar" ? <Navigate to="/settings" replace /> : <MorePage />;
}

export function App() {
  return (
    <Routes>
      {/* What a signed-out person sees: no navigation, no data, no calls to the API (SET-07). */}
      <Route path="login" element={<LoginPage />} />
      <Route path="no-access" element={<NoAccessPage />} />
      <Route path="request-access" element={<RequestAccessPage />} />
      <Route path="data-deleted" element={<DataDeletedPage />} />
      <Route path="privacy" element={<PrivacyPage />} />
      {/* The app frame. At the main address it shows the public homepage to a visitor instead (SET-10). */}
      <Route element={<ShellGate />}>
        <Route index element={<DashboardPage />} />
        <Route path="giving" element={<GivingPage />} />
        <Route path="giving/log" element={<LogGiftPage />} />
        <Route path="giving/special" element={<SpecialContributionsPage />} />
        <Route path="health" element={<HealthPage />} />
        <Route path="health/weight" element={<Suspense fallback={<Skeleton lines={4} />}><LogWeightPage /></Suspense>} />
        <Route path="health/workouts" element={<LogWorkoutPage />} />
        <Route path="car" element={<CarPage />} />
        <Route path="car/log" element={<LogOdometerPage />} />
        <Route path="car/maintenance" element={<MaintenancePage />} />
        <Route path="car/stats" element={<Suspense fallback={<Skeleton lines={4} />}><MileageStatsPage /></Suspense>} />
        <Route path="car/import" element={<ImportMileagePage />} />
        <Route path="groceries" element={<GroceriesPage />} />
        <Route path="more" element={<More />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/admin" element={<AdminPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
