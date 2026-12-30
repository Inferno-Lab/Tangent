# Deploy the free test track

One free web service on Render runs everything: the school API, the console API, the school admin (at `/`) and the console (at `/console/`). A free Neon database holds the school list and each school's own database. Nothing here costs money. When Render's free service is idle for 15 minutes it sleeps; the next visit takes about a minute to wake it. That is fine for testing.

You make two accounts (Neon and Render). Everything else is in this repository.

## 1. Neon: the database

1. Go to **neon.tech** and sign up (GitHub or Google works).
2. Create a project called `tangent`. Region: **Singapore** (closest to India). Postgres version: the newest offered.
3. On the project page press **Connect**. Under *Connection string*:
   - switch **Connection pooling** to **off** (the console needs the *direct* connection),
   - copy the string. It starts with `postgresql://` and ends with `?sslmode=require`.
4. Keep that string private. You paste it in step 3 below.

Free limits: 0.5 GB storage per project. The test school (840 students, a term of attendance, its photos and report cards) uses well under that.

## 2. GitHub: the code

The repository already exists at `Inferno-Lab/Tangent`. Render builds from `main` (the owner's service tracks it), so a change goes live only once it is on `main`.

## 3. Render: the service

1. Go to **render.com** and sign up with GitHub. Allow it to read `Tangent`.
2. **New +** → **Blueprint** → pick `Tangent` → branch `main` → **Connect**.
3. Render reads `render.yaml` and shows one service, `tangent`. It asks for one value, `REGISTRY_DATABASE_URL`: paste the Neon string. (The console's second step needs nothing here: at your first sign-in it shows a key to add to an authenticator app (Google or Microsoft Authenticator), and asks for the app's code from then on.)
4. Press **Apply**. The first build takes 6 to 10 minutes.
5. When the service says **Live**, open `https://<your-service>.onrender.com`.

If `tangent` is already taken as a name, Render proposes another one. That is fine: nothing else depends on the name.

### Your own address

The owner's service answers at `https://tangent.uno` (Render → your service → Settings → Custom Domains; then the DNS records it shows). Four values in **Environment** say so: `ADMIN_BASE_URL`, `API_BASE_URL`, `CONSOLE_URL` and `CORS_ORIGINS`. `render.yaml` sets them for tangent.uno; a service not synced from the Blueprint gets them by hand, and another address needs its own. They are what links in emails and new app builds point to.

### Each school at its own address (`sunrisevalley.tangent.uno`)

Off until you turn it on, because the names must exist first. In this order:

1. Render → your service → Settings → Custom Domains → add `*.tangent.uno` (a wildcard works on the free plan; the workspace includes two custom domains, more cost a little each month). `tangent.uno` itself must stay added too.
2. At your DNS host add the three CNAME records Render shows: `*` → `<service>.onrender.com`, `_acme-challenge` → `<service>.verify.renderdns.com`, `_cf-custom-hostname` → `<service>.hostname.renderdns.com`. Remove any AAAA record for these names; on Cloudflare keep the cloud grey (DNS only).
3. Wait until Render says **Verified** and **Certificate issued**, and `https://anything.tangent.uno` opens a page saying no school is there.
4. Render → Environment → add `SCHOOL_DOMAIN` = `tangent.uno` and save (the service restarts).

From then on `https://tangent.uno/s/<name>` moves to `https://<name>.tangent.uno`, and emails, invitations and QR codes use it. The name is the school's **Web address** (console → the school → More → Details). Everyone signs in once more, since a sign-in belongs to one address. If files are kept in your own bucket, open its connection in the console and press Test: it prints the CORS rule that now needs `https://*.tangent.uno`. Taking `SCHOOL_DOMAIN` out again brings the old addresses back.

## 4. Sign in

| Where | Address | Sign in with |
| --- | --- | --- |
| Console | `https://<service>.onrender.com/console/` | `kaushal@tangent.uno`, the password from Render → your service → **Environment** → `BOOTSTRAP_PASSWORD`, then the code from your authenticator app |
| Test school admin | `https://<service>.onrender.com/s/sunrise-valley` | `principal@sunrisevalley.example` and your `TEST_PASSWORD`, then a code from the authenticator made as the school moved in (below) |
| Phone app (a build for `sunrise-valley`) | the app | a parent's phone (in `.tangent-data/manifest.json` after the load); the first time, “Forgot it?” and the code from the Test inbox set the password |

The service starts with no school. Move the test school in from your computer, through the console, as onboarding would
(`docs/test-school.md`); it takes a few minutes:

```bash
API=https://<service>.onrender.com BOOTSTRAP_PASSWORD=<from Render> CONSOLE_TOTP_SECRET=<the key your authenticator was given> TEST_PASSWORD=<one you choose> node tools/dataset/load.mjs
# The test school's principal gets an authenticator as it moves in: its key is in .tangent-data/authenticators.json.
```

Anyone with the address and the passwords can open the test school, so keep real data out of this environment.

Texts and emails are caught in the console under **Test inbox**; nothing is sent to real phones. New schools created from **Onboarding** get their invite and sign-in codes there.

Optional: to hear about trouble (a new kind of error, a school not answering, a failed backup or restore drill), add an Alerts connection in the console under **Integrations** (Slack, Discord or e-mail: the template asks for the webhook address or the inbox). Backups run daily and a restore drill weekly; both show on the console's **Health** page.

Messages, files and payments: the test track starts in test mode (the switch at the top of **Integrations**), so texts and emails land in the console's **Test inbox**, files are kept in the database and payments open a test checkout. To try a real provider, add it in the console under **Integrations**, route it, and put your own number on the allow-list; nothing else changes. For real families turn the switch to live (a second person approves; the console lists what is not live yet). A File scanning connection (ClamAV) scans uploads. See `docs/integrations.md`.

## 5. Optional: app builds

The console's **Build the app** (a school's page → Technical → App builds) starts the GitHub Actions workflow (`.github/workflows/mobile-build.yml`). Each build gets a one-time code to fetch its signing kit from the console and to report back, so no signing secret sits in GitHub. Everything is a connection under the console's **Integrations**; each template says where to find every value:

1. **App builds → GitHub**: the repository (`Inferno-Lab/Tangent`), the branch (`main`) and a fine-grained token with **Actions: read and write** on it. Test lists the workflow.
2. **Phone notifications → Firebase**: the service account and the app files (`google-services.json`, `GoogleService-Info.plist`). Test checks the files belong to the project.
3. **App stores → Google Play** (the upload key store, its passwords and a service account with release rights; the track) and/or **App Store Connect** (team ID, issuer ID, key ID and the `.p8` key).

Android builds go to the chosen Google Play track; iPhone builds go to TestFlight. The link appears on the school's page when the workflow reports back.

**Before publishing an app whose drivers share the van or bus by phone:** the driver's phone keeps sharing its place during a trip
with the screen locked (a foreground service on Android, the `location` background mode on iPhone). Google Play asks for a declaration
of foreground services in the Play Console (App content) with a short video of a trip being started; the App Store review asks what
the background location is for. Say that only the driver's phone shares, only between starting and ending a trip, with a notification
showing. A school that uses a GPS device in the vehicle needs none of this for its drivers.

### What the app does against the test track

A build made with `SCHOOL` and `API_BASE_URL` (the workflow passes both) signs in with the school's real accounts (as the console sets for each role: phone or email, password or PIN, and a code where it asks one, which the Test inbox shows) and reads every screen from the family API (`/v1/f/*`). It follows what the console set for the school: tabs, Home cards and quick buttons, languages, the privacy notice and consent. What a teacher marks in the app shows up in the admin. Payments open the provider's checkout (the test checkout on the test track), and files, the library, transport with the live bus and the gallery work from the school's data. Push notifications reach the phone once the Firebase connection is set (`docs/integrations.md`, Phone notifications).

## Updating

Pushing to `main` redeploys automatically. Database changes are applied by the server at start, to the registry and to every school (four at a time) before it takes requests; **Releases** then signs schools off wave by wave, and its **Database changes** tab shows what ran where.

## Using real infrastructure later

The same steps run on AWS: a cell in the console gets the `aws-cell` target, and the blueprints under **Blueprints** describe what is created for each school.
