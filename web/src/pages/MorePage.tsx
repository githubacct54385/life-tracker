import { HubLink } from "../ui/HubLink";
import { Page } from "./Page";

export function MorePage() {
  return (
    <Page title="More">
      <HubLink to="/homework" icon="homework" title="Homework" description="Plans with daily tasks, and what was done each day" />
      <HubLink to="/settings" icon="settings" title="Settings" description="Appearance, time zone and sign out" />
    </Page>
  );
}
