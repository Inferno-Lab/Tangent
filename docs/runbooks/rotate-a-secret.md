# Rotate a secret

## A provider's key (SMS, WhatsApp, email, payments, storage, maps)

1. Make a new key at the provider (its page is named in the console's setup steps for that connection).
2. Console → Integrations → the connection → type the new key → Save. A live connection whose keys change goes back to
   **test**: press Test, then **Take live**, which a second person approves.
3. Delete the old key at the provider once messages or payments are going through on the new one (Integrations →
   Activity shows each send).

## Signing tokens (`JWT_SECRET`)

Sessions are signed with `JWT_SECRET`. To change it without signing everyone out:

1. Set `JWT_SECRET_PREVIOUS` to the current value and `JWT_SECRET` to a new random value (at least 32 characters) on
   every API server (Render → the service → Environment), then deploy.
2. Tokens signed with the old secret keep working until they expire (minutes); new ones use the new secret.
3. After a day, remove `JWT_SECRET_PREVIOUS` and deploy again.

If the secret leaked, skip step 1's `JWT_SECRET_PREVIOUS`: everyone signs in again, which is the point.

## A school's staff or family password

The person uses "Forgot it?" on the sign-in page (a code to their phone or email); "Sign out on every device" in their account ends
their sessions. The school's admin can also send a new invitation from Staff or Students. To sign everyone in a school
out at once, pause it (console → the school → More → **Pause this school**, a second person approves) and bring it back.

## The sealing key (`SECRETS_KEY`)

`SECRETS_KEY` seals every stored secret in the registry: the school database addresses, the connections' keys, the
authenticator keys and the vault. To change it:

1. Set `SECRETS_KEY_PREVIOUS` to the current value and `SECRETS_KEY` to a new random one (Render → the service →
   Environment), then deploy. **Never change `SECRETS_KEY` without the old one in `SECRETS_KEY_PREVIOUS`**: no school's
   database could be opened.
2. At start-up the console seals everything again with the new key and tells the Alerts when nothing is left on the old one.
3. Then remove `SECRETS_KEY_PREVIOUS` and deploy again. Without a `BACKUP_KEY` of its own, backups taken before the change open
   only while `SECRETS_KEY_PREVIOUS` is set, so keep it for the 14 days they are kept.

If it leaked, treat it as a breach too ([breach.md](breach.md)): what it sealed may have been read, so also rotate every
provider key (above) and every school database password (through the School databases connection).
