# WakeUp privacy policy

Last updated: 1 December 2026

WakeUp is a personal class app made by nhako. It has no ads, no analytics and no tracking. This page says what leaves your device and why.

## Without signing in

Everything stays on your device: your timetable, tasks, settings, open apps and layout. Nothing is sent to WakeUp’s servers.

## When you sign in to sync

You sign in with Google through Supabase, which hosts WakeUp’s database. Supabase receives your Google account’s email address, name and profile picture link, as Google shares them with any sign-in.

To keep your devices in step, WakeUp stores this in that database:

- **Timetable and tasks:** your classes, class changes (replacements, cancellations), tasks and semester dates, with any notes you wrote on them.
- **Settings:** theme, accent colour, week start, nickname, reminder choices, attendance tracking preference, the class label, the Today layout, your university and the apps you added (their name, address, colour and logo).
- **University suggestions:** only if you press Suggest my university: the university and learning site you typed, your note, and the names and addresses of the apps you added. Only you and the owner can read them; the owner uses them to add your university for everyone.
- **Your calendar link:** only if you press Get my link (Settings → Timetable): a secret link, your time zone and whether tasks are included. Anyone who has the link can see your classes, exams and events (and tasks, if you include them), so share it only with your own calendar. Stop sharing ends it at once.
- **A random device id:** so a device can tell its own changes from another’s. It is not your device’s name or any hardware id.

Only you can read or change these rows: the database refuses every other account. WakeUp never stores your passwords for your university, Microsoft or any other site.

## When you send feedback

Only when you press Send in Help & feedback. The owner reads it to fix bugs and answer you. It holds:

- **What you wrote:** and whether it’s a bug, an idea or a question.
- **A screenshot:** only if you attach one, kept in a private store only the owner can open.
- **App details:** only if Include app details is on (it is, and you can turn it off and see exactly what’s sent first): WakeUp’s version, your system and device model, your university and the last 50 lines of WakeUp’s own error log, with emails and keys hidden.
- **An email:** only if you leave one for a reply. Signed in, the report is tied to your account so you can see its status; signed out, it isn’t, and a scrambled form of your network address is kept for a day’s limit.

## What else WakeUp contacts

- **GitHub:** to check for and download updates. GitHub sees your IP address, as with any download.
- **WakeUp’s database:** to list the universities you can pick, also without signing in. It sees your IP address and nothing else.
- **The sites of apps you add:** once, to fetch their own logo.
- **Your learning site’s calendar:** only if you connect its deadlines: WakeUp fetches its calendar link from your device every few hours. The link stays encrypted on that device and is never synced.
- **Google:** to show your profile picture.
- **The apps you open:** Your university’s learning site, Outlook, Teams, AI assistants and the rest are those websites themselves, under their own privacy policies. Their sign-ins stay on your device.

## Your choices

- **Sign out:** stops syncing on that device.
- **Sign out everywhere:** ends the sign-in on every device at once.
- **Delete my cloud data:** removes your timetable, tasks and settings from the database and signs out every device. Each device keeps its own copy. University suggestions and feedback you sent stay until the owner has looked at them; ask to have them removed sooner.
- **Delete your account:** to also remove the sign-in account itself, ask nhako on GitHub.

## Changes

If this policy changes, the new version ships with the app and shows here.

## Contact

Questions or requests: https://github.com/kimzam30/WakeUp/issues

## Legal

© 2026 nhako. All rights reserved.

WakeUp is an independent project. It is not affiliated with, endorsed by or sponsored by Multimedia University (MMU), Microsoft, Google, Anthropic, OpenAI or any other organisation whose website or service it opens. Product names, logos and trademarks belong to their owners and are used only to identify those services.

Licence: LICENSE. Open-source components: THIRD_PARTY_NOTICES.md.
