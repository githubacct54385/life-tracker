import { HubLink } from "../ui/HubLink";
import { SETTINGS, moreItems } from "../nav/destinations";
import { loadPreferences } from "../settings/preferences";
import { Page } from "./Page";

/** The items the person left out of the menu (ADR-0033), then Settings. */
export function MorePage() {
  return (
    <Page title="More">
      {moreItems(loadPreferences().menuItems).map((dest) => (
        <HubLink key={dest.path} to={dest.path} icon={dest.icon} title={dest.label} description={dest.description} />
      ))}
      <HubLink to={SETTINGS.path} icon={SETTINGS.icon} title={SETTINGS.label} description={SETTINGS.description} />
    </Page>
  );
}
