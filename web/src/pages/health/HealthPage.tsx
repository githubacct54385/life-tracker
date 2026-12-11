import { HubLink } from "../../ui/HubLink";
import { Page } from "../Page";

/** Health home. Weight is the only thing tracked here (workouts live in a separate app and were removed from Life Tracker). */
export function HealthPage() {
  return (
    <Page title="Health">
      <div className="space-y-4 text-ink">
        <div className="grid gap-3 sm:grid-cols-2">
          <HubLink to="/health/weight" icon="scale" title="Weight" description="Log and chart your weight" />
        </div>
      </div>
    </Page>
  );
}
