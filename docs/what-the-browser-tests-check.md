# What the browser tests check

These tests open the real app in a real browser (Chromium) and do what a person would do: tap, type, reload, go offline. They run on every change. Most also check three screen sizes (phone, tablet, desktop) and that nothing scrolls sideways.

The story keys in the headings, such as GRO-02, are the Linear issues each section comes from.

This page is for reading, not for running. Each line is one thing the app is checked for. A test fails if this page and the browser tests disagree about which features are covered, so a new feature test needs a new line here.

For the technical list, run `pnpm tests:list`. For what only a person can check, see [manual-checks.md](manual-checks.md).

## The whole app (FND-01, FND-04, FND-05, MIG-04, SET-01, OPS-14)

- The site loads, and a visitor who is not signed in gets nothing from the data. <!-- AC-FND-01.2 AC-MIG-04.2 AC-MIG-04.3 AC-MIG-04.6 -->
- A signed-in person who is not the owner is refused everywhere. An expired or tampered sign-in is refused. <!-- AC-MIG-04.2 AC-MIG-04.3 AC-MIG-04.6 -->
- Navigation fits each screen: bottom tabs on a phone, a side rail on a tablet, a sidebar on a desktop, in light and dark themes. <!-- AC-FND-04.1 AC-FND-04.2 AC-FND-04.3 AC-FND-04.4 AC-FND-04.5 -->
- On a phone, a tablet and a desktop, the menu has the same five entries (Home, Giving, Health, Car, More), and Settings, Groceries and Homework are found under More, which stays highlighted. <!-- AC-FND-04.1 -->
- The app can be installed on a phone, and the opening screen still loads with no signal, with a message. Private data is never kept for offline use, except the grocery list. <!-- AC-FND-05.2 AC-FND-05.3 -->
- Saving a reading uses the time zone chosen in Settings. <!-- AC-SET-01.5 -->
- Most of the tests below run against the real server and a real database, not pretend ones. <!-- AC-OPS-04.3 -->
- When the database, document storage or the sign-in check is not available, a banner on every page says which one in plain words, fits phone, tablet and desktop, passes the contrast scan in light and dark, and goes away by itself when the part is back. <!-- AC-OPS-14.3 AC-OPS-14.6 -->

## Easy to use for everyone (SET-02)

- An automatic scan finds no accessibility problems on any main screen, in light and dark themes. <!-- AC-SET-02.1 AC-SET-02.4 -->
- Everything can be reached and used with the keyboard alone, and shows where you are. <!-- AC-SET-02.2 -->
- Every button and link is big enough to tap on a phone. <!-- AC-SET-02.3 -->
- A button is disabled while it saves and shows a spinner, and only one request is sent. <!-- AC-SET-02.7 -->
- Each screen has its own tab title, and every menu item has an icon. <!-- AC-SET-02.8 -->
- A slow screen shows placeholder bars, not bare text. <!-- AC-SET-02.9 -->
- Tapping anywhere on a Home tile opens its screen. <!-- AC-SET-02.10 -->
- The delete confirmation fades in and out, and with reduced motion it does not animate. <!-- AC-SET-02.6 -->

## Try it without signing in, the demo (DEM-01, SET-10)

- The demo page shows its ribbon, talks to no server, and fits every screen size. <!-- AC-DEM-01.1 AC-DEM-01.2 AC-DEM-01.4 -->
- The demo shows the real Home, Giving, Health and Car screens on made-up data, with a ribbon on every screen that says nothing can be changed and links to Request access. Its menu has exactly those four screens, other addresses (settings, admin, groceries, login) lead back to its Home screen, and none of it talks to a server or scrolls sideways. <!-- AC-SET-10.3 AC-SET-10.15 -->
- Home shows the This week card, Health shows the weekly workout chart with its goal and the weight and workouts chart, and Car shows the service gaps chart and the cost charts, all on made-up data. <!-- AC-SET-10.8 AC-SET-10.10 AC-SET-10.11 AC-SET-10.12 AC-SET-10.13 -->
- Pressing a save button in the demo shows the demo note (which can be dismissed with the keyboard), sends nothing, and the data is the same after reloading. <!-- AC-SET-10.14 -->
- The four demo screens and the note pass the contrast and accessibility scan in light and dark. <!-- AC-SET-10.3 AC-SET-10.14 -->

## Home (DSH-01, DSH-02)

- Home shows the latest weight, workouts, giving and odometer, with quick actions, in one column on a phone and a grid on wider screens. <!-- AC-DSH-01.1 AC-DSH-01.2 AC-DSH-01.3 AC-DSH-01.4 -->
- A "This week" card on top shows miles, workouts, weight change and giving, with "No data" where there is nothing, in one column on a phone and two on wider screens. <!-- AC-DSH-02.6 -->

## Car: odometer and mileage (MIL-01, MIL-03, MIL-04)

- Logging a reading: the box is ready to type in, there is no date to fill in, and the reading is still there after a reload. <!-- AC-MIL-01.1 -->
- A reading lower than the last one asks you to confirm first. <!-- AC-MIL-01.2 -->
- A reading can be edited and deleted. <!-- AC-MIL-01.4 -->
- The mileage chart is drawn, has a text version, and fits every screen size. <!-- AC-MIL-03.4 -->
- A mileage spreadsheet can be imported, and importing the same file again adds nothing. <!-- AC-MIL-04.1 AC-MIL-04.4 -->
- A file with the wrong columns is refused with a clear message, and the preview marks rows that differ from the sheet. <!-- AC-MIL-04.3 -->

## Car: maintenance (MIL-05, MIL-06, MIL-07, MIL-08, MIL-09, MIL-10, MIL-11)

- A service can be logged: type, date, place, cost. A new place is offered next time, and a service done at home needs no place. <!-- AC-MIL-05.1 AC-MIL-05.2 AC-MIL-05.3 AC-MIL-05.4 -->
- The odometer starts at the latest reading, and a date in the future is refused. <!-- AC-MIL-05.5 AC-MIL-05.6 AC-MIL-05.9 -->
- A service can be edited and deleted. <!-- AC-MIL-05.8 -->
- The summary shows when each type was last done and the miles since. With no services it says what to do next. <!-- AC-MIL-06.2 AC-MIL-06.3 AC-MIL-06.6 -->
- The history can be narrowed to one type or one place, with the total of what is shown. <!-- AC-MIL-06.1 AC-MIL-06.4 -->
- A place can be renamed, and removed only when no service uses it. <!-- AC-MIL-06.5 -->
- Every view fits phone, tablet and desktop. The form is a sheet from the bottom on a phone and a side panel on a computer. <!-- AC-MIL-06.7 AC-MIL-06.8 AC-MIL-06.9 -->
- "Service due" shows each tracked service with its state in words, fits phone, tablet and desktop, and the interval form can be filled in and saved from the keyboard. <!-- AC-MIL-09.8 -->
- The "Gaps between visits" chart is drawn with its interval line and a table of the same numbers, fits phone, tablet and desktop, and passes the contrast scan in light and dark. <!-- AC-MIL-11.6 -->
- The "Costs" card draws spend per month, by place and by kind of service, shows the cost per mile and the services with no cost, has a table for every chart, fits phone, tablet and desktop, and passes the contrast scan in light and dark. <!-- AC-MIL-10.6 AC-MIL-10.8 -->
- A photo or PDF can be attached to a service and is still there after a reload. Other file types are refused. <!-- AC-MIL-07.2 AC-MIL-07.3 AC-MIL-07.5 -->
- Documents are private: without the owner's sign-in none can be read, added or removed. <!-- AC-MIL-07.2 -->
- Deleting a document or a service removes the stored files. <!-- AC-MIL-07.6 -->
- A large PDF shows its size first and goes through whole. <!-- AC-MIL-07.10 AC-MIL-07.11 -->
- A photo opens full screen, and Download saves it under a made-up name. <!-- AC-MIL-07.12 AC-MIL-07.13 -->
- Several files can be chosen at once, and the list fits a phone. <!-- AC-MIL-07.14 AC-MIL-07.17 AC-MIL-07.18 AC-MIL-07.19 AC-MIL-08.9 -->

## Health (HLT-01, HLT-02, HLT-03, HLT-04, HLT-05, HLT-06)

- Weight: a weight is saved, a second one on the same day asks before replacing, and it can be deleted. The chart has a text version. <!-- AC-HLT-01.1 AC-HLT-01.2 AC-HLT-01.3 -->
- Workouts: a timed workout and a push-up count can be saved, listed, edited and counted. Push-ups ask how many, not how long. <!-- AC-HLT-02.1 AC-HLT-02.3 AC-HLT-02.4 -->
- Health shows the history, weekly and monthly totals and the streak. <!-- AC-HLT-04.1 AC-HLT-04.2 AC-HLT-04.3 -->
- A weekly goal of workouts can be set on Health. A bad number is refused, and the goal is still there after a reload. <!-- AC-HLT-05.6 -->
- The weekly workout chart is drawn for the last 12 weeks, has a table of the same numbers, and fits every screen size. <!-- AC-HLT-05.7 -->
- The weight and workouts chart is drawn with its line and bars, has a table of the same numbers, fits every screen size, and passes the contrast scan in light and dark. <!-- AC-HLT-06.5 -->
- A person imports an Apple Health export. A made-up export (with thousands of records and files the importer must never open) is chosen on the Health import screen and read by the real background worker: it shows what was found by type and date, and how many could not be used. Importing saves only the workouts, as watch workouts on the day the watch wrote, and no request carries the file, its XML or anything from it. The same export again adds nothing. A file that is not a ZIP is refused, a bad row or too many rows is refused by the server, and a request without the custom header is refused. <!-- AC-HLT-03.1 AC-HLT-03.2 AC-HLT-03.4 AC-HLT-03.6 -->
- A large export is read in the background with a progress bar, Cancel works while it reads and saves nothing, and a file that is not an export is refused in plain words. <!-- AC-HLT-03.3 AC-HLT-03.7 -->
- The import screen fits phone, tablet and desktop at every step with no sideways scrolling, has buttons big enough to tap, can be used with the keyboard alone, and passes the contrast scan in light and dark. <!-- AC-HLT-03.5 -->

## Giving (GIV-01, GIV-02, GIV-03, GIV-04)

- A regular gift keeps its default description, appears in the totals, and can be edited and deleted. Gifts are listed by month. <!-- AC-GIV-01.1 AC-GIV-02.3 -->
- A special contribution has a description and no month, and is totalled on its own. <!-- AC-GIV-02.1 AC-GIV-02.2 -->
- Giving shows the year's totals and marks a month with no gift. <!-- AC-GIV-03.2 AC-GIV-03.3 -->
- The giving chart and its table fit every screen size. <!-- AC-GIV-04.6 -->

## Groceries (GRO-01, GRO-02)

- Items are added and sorted into store sections, ticked off, moved, and kept after a reload. Finish trip clears the list. <!-- AC-GRO-01.1 AC-GRO-01.2 AC-GRO-01.3 AC-GRO-01.5 -->
- The grocery list fits every screen size, and every tap target is big enough. <!-- AC-GRO-01.7 -->
- With no signal the list opens from the saved copy, changes show at once, and they reach the server when the signal returns. <!-- AC-GRO-02.1 AC-GRO-02.2 AC-GRO-02.3 AC-GRO-02.7 -->

## Homework (HWK-01)

- A plan is made with a name, dates, the days of the week and two tasks. A break day is switched off and back on, and a day that already has marks refuses to switch off. Today is marked with a typed title and a picked choice, and both are still there after a reload. The Home card and the list show the plan. The server refuses a pick that is not on the choice board, and a plan that is not there answers "not found". <!-- AC-HWK-01.1 AC-HWK-01.2 AC-HWK-01.3 AC-HWK-01.4 AC-HWK-01.5 AC-HWK-01.6 AC-HWK-01.7 AC-HWK-01.9 -->
- The three Homework screens fit every screen size, every tap target is big enough, they pass the accessibility check in light and dark, and the new plan form and the plan page work by keyboard. <!-- AC-HWK-01.9 -->

## Homework: missed days and owed (HWK-02)

- A plan whose days have passed with nothing done shows the owed count and a "Not enough time" warning (words and an icon) with both numbers. A missed day is flagged, is made up by marking its tasks, says when it was made up, and the owed count drops. Clearing the mark makes it owed again, and it is still owed after a reload. A day outside the plan is refused by the server. <!-- AC-HWK-02.1 AC-HWK-02.2 AC-HWK-02.3 AC-HWK-02.4 AC-HWK-02.5 AC-HWK-02.6 -->
- The plan screen with a missed day, a made-up day, the owed count and the warning fits every screen size, passes the accessibility check in light and dark, and works by keyboard. <!-- AC-HWK-02.6 -->

## Homework: copy a plan, history and delete (HWK-03)

- A plan with a choice board and one mark is finished, so it is listed under "Finished plans" with its done, made up and owed counts and still opens with its mark. Copying it with new dates brings the tasks and the board's options across and no mark, and the new plan is listed as current. A copy of a plan that is not there is refused as "not found" and creates nothing. Delete asks first: Keep it deletes nothing, Yes removes the plan and its marks and leaves the copy. <!-- AC-HWK-03.1 AC-HWK-03.2 AC-HWK-03.3 AC-HWK-03.4 AC-HWK-03.5 -->
- The list with both groups, the copy form and the delete question fit every screen size, pass the accessibility check in light and dark, and work by keyboard. <!-- AC-HWK-03.5 -->

## People and sign-in (SET-05, SET-07, SET-08, SET-09, SET-10, SET-11)

- The owner opens Settings, then Admin, invites a person by Google email, and gets a short message to copy that names the site, the email and the 14 days. The person signs in with Google in their own window (a pretend Google on the same computer, checked like the real one), is taken into the app, and shows in the owner's list as a signed-in user with the invitation used up. Removing their access blocks their very next request, restoring it lets them back in. <!-- AC-SET-08.2 AC-SET-08.3 AC-SET-08.4 AC-SET-08.6 AC-SET-07.1 -->
- A person who is not an admin sees no Admin entry in Settings, the Admin address says "Not found", and every admin route answers "not found" to them, while the owner can still list everyone. <!-- AC-SET-08.1 AC-SET-08.7 -->
- The Admin page, with its people, invitations and the message to copy, fits phone, tablet and desktop with no sideways scrolling, every control can be reached and used with the keyboard and is big enough to tap, and it passes the contrast scan in light and dark. <!-- AC-SET-08.8 -->
- The owner deletes a person's data for good. The confirmation asks for the person's email: a wrong one leaves the button off, and the server refuses it too, so nothing is deleted. The right one removes the person's data and account, shows a message to copy with the date, and the person's session stops working and signing in again ends at the "No access" page. An admin's row has no delete button, and the server refuses to delete an admin even with the right email. The typed-email confirmation fits at every width, works from the keyboard, and passes the contrast scan in light and dark. <!-- AC-SET-08.5 AC-SET-08.6 -->
- A person deletes all their own data. Settings offers "Delete my data" to an ordinary person and never to an admin. A wrong email says so and deletes nothing. Their own email deletes everything, including the grocery list, ends their session and lands on a "Data deleted" page with the date. The same Google account is then refused at sign-in ("No access"), and the person is gone from the owner's list. An admin is refused by the server with a clear reason. <!-- AC-SET-09.1 AC-SET-09.2 AC-SET-09.4 AC-SET-09.5 AC-SET-09.6 AC-SET-09.9 -->
- The Delete my data box (with a refusal showing), the Data deleted page and the Privacy page fit phone, tablet and desktop with no sideways scrolling, make no call to the API (the two pages), can be used with the keyboard alone, have buttons big enough to tap, and pass the contrast scan in light and dark. <!-- AC-SET-09.8 -->
- A visitor asks for access. The "No access" page offers "Request access", which opens a page asking only for an email and an optional message of up to 200 characters. After sending, the page says the same thing whether the email is new, repeated or already has access. A token the bot check does not accept stores nothing, and a repeat of the same email is still one request. The owner sees the request with a count on Settings, approves it into an invitation, and it leaves the list. <!-- AC-SET-05.1 AC-SET-05.2 AC-SET-05.3 AC-SET-05.6 -->
- A signed-out visitor can reach only the request routes. The Admin and person routes answer 401, and the request write without the custom header is refused. <!-- AC-SET-05.5 AC-SET-10.5 -->
- The owner cancels an invitation with one tap on the Admin page. It leaves the list, the address can then no longer sign in (it ends at "No access"), another waiting invitation is untouched, and an invitation that does not exist is refused. <!-- AC-SET-08.10 -->
- With 50 requests waiting, the next one is refused and nothing more is stored. <!-- AC-SET-05.4 -->
- The request page fits phone, tablet and desktop with no sideways scrolling, with and without the answer showing, can be used with the keyboard alone, has a button big enough to tap, and the page and the Admin list of requests pass the contrast scan in light and dark. <!-- AC-SET-05.8 -->
- A person's time zone and weight unit follow them to a second device. After changing both on one device, a new browser window signed in as the same person shows them in Settings, while its theme is still its own. A time zone that is not real, a unit that is not lb or kg, and an empty save are refused and change nothing, and another person's settings are different. <!-- AC-SET-08.9 -->
- Signing in with Microsoft. The login page offers both "Sign in with Google" and "Sign in with Microsoft" with nothing else added. A person with a personal Microsoft account signs in from the button (even when Microsoft writes their address in capitals), reaches the app and saves their own data. Deleting their data ends their session, and the owner can invite them again and they sign in again, twice in a row. Settings, Account says "Signed in as" and their own address in lower case, with no "(owner)". <!-- AC-SET-11.1 AC-SET-11.3 AC-SET-11.5 AC-SET-11.9 -->
- A work or school account, a token with no email, and an address nobody invited all end at the same "No access" page with the same words, with no session and nobody created. <!-- AC-SET-11.2 -->
- The same address through Google and through Microsoft is one person: the Microsoft session sees what the Google session saved, and the Admin list has one row. <!-- AC-SET-11.4 -->
- The login page's two buttons are reached in order with the keyboard, are big enough to tap at phone, tablet and desktop widths, and the page does not scroll sideways. <!-- AC-SET-11.7 -->
- The public homepage. A visitor at the main address sees "Life Tracker" with "Try the demo", "Sign in" and "Request access", no app navigation, and the only call to the API is the one "who is signed in?" question. The buttons lead to the demo, the login page (which has a link back) and the request page. A visitor who opens an app page such as Car is sent to the login page. A person signed in with the owner's Access login or with Google sees the app at the main address, not the homepage. <!-- AC-SET-10.1 AC-SET-10.4 -->
- The homepage and the login page fit phone, tablet and desktop with no sideways scrolling, have buttons big enough to tap, can be used with the keyboard alone, and pass the contrast scan in light and dark. <!-- AC-SET-10.6 -->
- A signed-out visitor who opens a page of the app is sent to the login page, signs in with Google through its one button (the pretend Google), lands in the app as the invited person, saves a weight, and signs out: the app then no longer opens and leads back to the login page. The session cookie is HttpOnly, Secure and SameSite=Lax. <!-- AC-SET-07.1 AC-SET-07.3 AC-SET-07.5 AC-SET-10.2 -->
- A Google account that was not invited reaches the "No access" page, gets no session and no cookie, sees no data, and is offered the way back to try another account. <!-- AC-SET-07.2 -->
- The owner signs in with Google in a window that has no Cloudflare Access token at all, as the same admin as before: Settings says "Signed in as" the owner's address with "(owner)", the Admin page is offered, and the Admin list answers by the session alone. <!-- AC-SET-07.10 -->
- The login page and the "No access" page fit phone, tablet and desktop with no sideways scrolling, make no call to the app's data, can be reached and used with the keyboard, and pass the contrast scan in light and dark. <!-- AC-SET-10.2 -->
