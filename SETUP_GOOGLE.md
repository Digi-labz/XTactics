# XTactics – Google Drive Sync Setup (2 minutes, free)

XTactics stores synced map data as plain JSON files inside a folder called **`XTactics Sync`** in **your own Google Drive**, using a tiny Google Apps Script Web App.

Why Google Drive + Apps Script:
- **100% free** (uses your normal Google Drive storage, no credit card, never pauses).
- **No sign-in for your friends** — only you deploy the script once; your friends just paste the invite into XTactics.
- **No overwriting** — each person in a group gets their own `member_<id>.json` file inside `XTactics Sync/GROUP_<CODE>/`.
- Supports **Upload map data**, **Download map data**, an **Auto-sync** toggle, and optional **10-minute live GPS location sharing** with your group.

---

## Step 1: Deploy the Google Drive Sync script (one time, on a computer)

1. Open [https://script.google.com](https://script.google.com) while signed into your Google account.
2. Click **New project**.
3. Rename the project at the top (e.g. `XTactics Sync`).
4. Delete any starter code in `Code.gs`, then copy-paste the entire contents of `google-sync/Code.gs` from this project and press **Ctrl+S** (Save).
5. Click **Deploy → New deployment**.
6. Click the gear icon next to *Select type* and pick **Web app**.
7. Set:
   - **Description:** `XTactics Sync v1`
   - **Execute as:** **Me**
   - **Who has access:** **Anyone**
8. Click **Deploy**.
9. Google will ask you to authorize Drive access for your own script:
   - Click **Authorize access** → pick your Google account.
   - If Google shows *"Google hasn't verified this app"*, click **Advanced → Go to XTactics Sync (unsafe) → Allow** (it is your own private script running on your own account).
10. Copy the **Web app URL** — it looks like:
    `https://script.google.com/macros/s/AKfycb.../exec`

*(Optional check: open that URL in a browser tab — you should see `{"ok":true,"app":"xtactics-google-sync",...}`.)*

---

## Step 2: Connect XTactics on your phone

1. Open XTactics → **☰ Menu → Settings & sync**.
2. Choose **Google Drive sync**.
3. Paste your Web app URL into **Google Drive Sync URL**.
4. Choose whether **Auto-sync** should be ON (automatically uploads edits and pulls updates every minute) or OFF (upload/download only when you tap the buttons).
5. Tap **Save**. The status line should say `Connected · Google Drive ready`.

---

## Step 3: Create a group & invite friends

1. Open **☰ Menu → Group & Google sync**.
2. Enter a group name (e.g. `Saturday crew`) and tap **Create + get code** — you get a 6-character code like `K7M2QP`.
3. Tap **Copy invite** and text it to your friends.
4. On each friend's phone:
   - Open **☰ Menu → Group & Google sync** → tap **Paste invite** (or paste the URL in Settings and enter the 6-char code in Group).
   - Done! Now everyone in the group can:
     - Tap **Upload map data** to push their pins, lines, and tracks to Google Drive.
     - Tap **Download map data** to pull everyone else's map data from Google Drive.
     - Toggle **Auto-sync** on or off anytime.
     - Toggle **Share my GPS location (every ~10 min)** on or off to share their live position with the group (works over GPS, Wi-Fi, and mobile data).

---

## Managing your Drive files

Open Google Drive and look for the folder **`XTactics Sync`**:
- Inside you'll see one folder per group (`GROUP_K7M2QP`, etc.).
- Inside each group folder:
  - `meta.json` — group name, member list, and live 10-min GPS locations.
  - `member_<id>.json` — each member's uploaded pins, lines, tracks, and event RSVPs.
- Photos stay on your phone (use **Export map file** to share photos) so sync stays fast on mobile data.
- To retire an old group completely, just delete its `GROUP_...` folder in Google Drive.
