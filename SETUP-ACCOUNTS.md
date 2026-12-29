# Connecting sign-in and My songs (Supabase)

Until these steps are done, the site runs in **test mode**: sign-in is off and a purple
banner says so. Everything else works. After step 3, everyone must sign in.

## 1. Create the project
1. Go to https://supabase.com, sign up, and click **New project**.
2. Pick a name (e.g. `solfa-staff`), set a database password (keep it somewhere safe),
   and choose the region closest to your users.
3. Wait a minute or two while it starts.

## 2. Create the tables
1. In the project, open **SQL Editor** → **New query**.
2. Open `supabase/schema.sql` from this folder, copy everything, paste it in, and press **Run**.
3. You should see "Success". This creates `profiles`, `songs` and `activity`, with security
   rules so each person only ever sees their own songs and history.

## 3. Connect the site
1. Open **Settings → API Keys**. If there is no publishable key yet, click
   **Create new API keys**.
2. Copy the **Publishable key** (starts with `sb_publishable_`).
3. Copy the **Project URL** (in the **Connect** dialog at the top of the project,
   looks like `https://abcdefgh.supabase.co`).
4. Open `js/config.js` and paste both values in place of the `PASTE_...` text. Save.

Never paste a **secret** key (`sb_secret_...`) into the site.

## 4. Run the site from a local web server
Google sign-in and the links in emails need a real web address, so `file://` won't do.
In VS Code, install the **Live Server** extension, right-click `index.html` →
**Open with Live Server**. It opens at `http://127.0.0.1:5500/index.html`.

## 5. Tell Supabase where the site lives
Open **Authentication → URL Configuration**:
- **Site URL**: `http://127.0.0.1:5500/index.html` for now (change it to the real web
  address when the site goes online).
- **Redirect URLs**: add `http://127.0.0.1:5500/**` (and later the real address with `/**`).

## 6. Emails (important before real users sign up)
Supabase's built-in email is only for testing: it sends 2 emails an hour and **only to
addresses on your Supabase team**. Strangers will not get their confirmation emails.

- **For testing now:** either add your test addresses to your Supabase team, or turn off
  **Authentication → Sign In / Providers → Email → Confirm email** so new accounts work at once.
- **Before launch:** set up an email service (Brevo, Resend or similar, most have a free tier),
  then fill in **Authentication → Emails → SMTP Settings**, and raise the limit under
  **Authentication → Rate Limits**. Turn **Confirm email** back on.

## 7. Google sign-in (optional, can be done later)
1. Go to https://console.cloud.google.com → create a project → **APIs & Services →
   OAuth consent screen**, fill in the app name and your email.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized JavaScript origins: `http://127.0.0.1:5500` (later also your real address)
   - Authorized redirect URI: `https://YOUR-PROJECT.supabase.co/auth/v1/callback`
     (Supabase shows the exact one on its Google provider page)
3. Copy the **Client ID** and **Client secret**.
4. In Supabase: **Authentication → Sign In / Providers → Google**, switch it on, paste both, save.

Until this is done, the "Continue with Google" button explains that Google sign-in isn't on yet.

## What is stored
- **profiles**: name, created automatically when someone signs up (email or Google).
- **songs**: title, format (solfa, letters, numbers or ABC) and the text of each saved song.
- **activity**: history of saves, opens, copies, downloads and deletes.

Each table has Row Level Security on, so the public key can only reach the signed-in
person's own rows.
