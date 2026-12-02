

## 11. Make staging public: the rehearsal of the cutover (SET-07, AC-SET-07.10)

Staging has been behind Cloudflare Access, so a visitor only ever saw Access's own login. This step lets everyone reach the app, so staging behaves like the live site will after the cutover: the homepage, the login page and the demo are open, and **the app's own sign-in is the gate**. The staging data is synthetic. Sign-in is by invitation only and every other route refuses a visitor (a test proves it).

You change one thing in the Cloudflare dashboard (Zero Trust, Access, Applications, the **staging** application, Policies). Nothing is deleted.

1. **Keep the smoke test's rule first.** The existing **Service Auth** policy for `smoke-test-staging` must be at the **top** of the list (drag it up if it is not). Requests that carry the smoke token are then still checked and signed by Access, so the smoke test keeps reading data as before.
2. **Add a rule that lets everyone through.** Add a policy named `Everyone (public)`, action **Bypass**, include **Everyone**, and put it **below** the Service Auth policy. Leave your own Allow policy where it is (it does no harm and is how you roll back).
3. Save. Open the staging address in a **private window**. You should see the Life Tracker homepage with "Sign in" and "Try the demo", not a GitHub page. Press Sign in: Google and Microsoft buttons.
4. Run the manual check AC-SET-07.10 in `docs/manual-checks.md`.
5. After the next staging deploy, confirm the `staging-smoke` status is green. If it is red, the rule order is probably wrong (the Bypass rule is above the Service Auth rule): move Service Auth to the top. If it stays red, tell the agent: the smoke test then needs the public-only version.

**Roll back:** delete the `Everyone (public)` policy. Access is in front again at once and your own Allow policy lets you in.

**Sign out** on staging now ends the app's session and goes to the login page. The production build keeps the Access sign-out until its own cutover, which is a one-line change in `web/src/settings/preferences.ts`.
