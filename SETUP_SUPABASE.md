# XTactics – optional Supabase live sync

XTactics works fully **without** this. The default mode is **Links only**: everything is shared by
link / QR code and nothing leaves the phone otherwise.

Turn on Supabase only if you want shared items, global pins and event RSVPs to **update by themselves**
(no re-sending links). It uses *your own* free Supabase project – nobody else's server.

## 1. Create the project (one time, ~5 minutes, on a computer)
1. Go to https://supabase.com, sign up (free plan is enough) and click **New project**.
   Pick any name (e.g. `xtactics`), a strong database password (save it in your password manager), and a region near you.
2. Wait until the project says it is ready.

## 2. Allow anonymous sign-ins
Each phone signs in anonymously – no emails or passwords for your friends.
- Dashboard → **Authentication** → **Sign In / Providers** (older dashboards: *Providers / Settings*)
  → turn on **Allow anonymous sign-ins** → Save.
- Recommended: Authentication → **Attack Protection** → enable CAPTCHA / keep the default rate limits, so
  strangers can't spam your project with sign-ups.

## 3. Create the tables + security rules
- Dashboard → **SQL Editor** → **New query** → paste the whole file `supabase/schema.sql` → **Run**.
- It should finish with "Success. No rows returned". Running it again is safe.
- This turns on Row Level Security: a phone can only read its own items, items marked Global, and
  items of people it follows; it can only change or delete its own.

## 4. Copy the two values the app needs
Dashboard → **Project Settings** → **API** (newer dashboards: **API Keys** / **Data API**):
- **Project URL** – looks like `https://abcdxyz.supabase.co`
- **anon / public key** (newer projects call it **publishable key**, starts with `sb_publishable_`)

**Never** put the `service_role` / **secret** key in the app – it bypasses all security rules.
The anon/publishable key is designed to be public; the RLS rules from step 3 are what protect the data.

## 5. Turn it on in the app (every phone that should sync)
XTactics → **☰ Menu → Settings** → Sharing mode → **Supabase live sync** → paste URL + key → **Save**.
The status line shows `Connected · device xxxx · synced <time>`.
Give your friends the same URL + key (they can't see your private data with it – see step 3).

## 6. Form a group (this is what makes it automatic)
**☰ Menu → Group (auto-sync)** → **Create + get code** (name it anything, you get a 6-character code like
`K7M2QP`). Your friends pick **Join** and type that code — they all need the same URL + anon key from step 4
(use **Copy invite** in the group panel to copy code + URL + key as one text message).

While you are in a group **everything you make syncs automatically**: pins, lines and recorded tracks go up
by themselves, and your friends' items arrive on your map as one layer per person. No links, no re-sending.
The panel lists who is in the group, has **Sync now**, and **Leave group** (leaving removes your items from
their maps). You can be in one group at a time; global pins and links still work alongside it.

Privacy: a group's items are readable only by members of that group (plus anything you mark **Global**).
The code is the only secret — anyone who types it correctly joins, so don't post it publicly.
Photos are never uploaded.

## How it behaves
- **Your items stay on your phone.** Only items you *share* (Share button) or mark **Global** are uploaded.
  Photos are never uploaded.
- **Following**: when a friend opens a link you sent while sync is on, their phone follows you, and from then on
  your shared items update live on their map. Unchecking your layer just hides it; **Delete layer** also unfollows.
- **Global pins** are visible to every phone using your project (they can hide them with the *Global pins* checkbox).
- **Event responses** (Going / Can't / On my way) sync for everyone who can see the event.
- **Un-sharing / deleting** an item removes it from Supabase and it disappears from followers' maps.
- If Supabase is down or the key is wrong, the app keeps working locally and links still work.
- Switch back anytime: Settings → **Links only**.

## Free plan limits
Plenty for a group of friends (500 MB database, Realtime included). Free projects pause after a week with no
activity – open the dashboard and click **Restore** if that happens.
