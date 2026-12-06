import { AuthProvider } from "../auth/AuthContext";
import { useRoute } from "../lib/router";
import { AnalyticsPage } from "../pages/AnalyticsPage";
import { AuthPage } from "../pages/AuthPage";
import { ReportDetailPage } from "../pages/ReportDetailPage";
import { ReportsPage } from "../pages/ReportsPage";
import { SettingsPage } from "../pages/SettingsPage";
import { Sidebar } from "./Chrome";
import { MapPage } from "./MapPage";

function Routes() {
  const route = useRoute();
  return (
    <div className="cp-app">
      <Sidebar route={route} />
      {route.page === "map" || route.page === "report-new" ? (
        <MapPage route={route} />
      ) : route.page === "reports" ? (
        <ReportsPage />
      ) : route.page === "report" ? (
        <ReportDetailPage id={route.id!} />
      ) : route.page === "analytics" ? (
        <AnalyticsPage />
      ) : route.page === "settings" ? (
        <SettingsPage />
      ) : (
        <AuthPage next={route.params.get("next")} />
      )}
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <Routes />
    </AuthProvider>
  );
}
