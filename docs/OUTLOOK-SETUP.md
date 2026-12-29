# Outlook setup for Standard Scheduler

This guide is for Hayden, the Microsoft 365 admin. After these steps, a new booking emails `support@standardcomputer.com` and creates an event on the support calendar.

The scheduler uses app-only Microsoft Graph access. Staff do not sign in to Microsoft from the booking pages.

## 1. Register the app in Entra

1. Open [Microsoft Entra admin center](https://entra.microsoft.com).
2. Go to **Identity → Applications → App registrations → New registration**.
3. Name it something like `Standard Scheduler`.
4. Choose **Accounts in this organizational directory only**.
5. Leave the redirect URI empty. This app does not use a browser login.
6. Click **Register**.
7. Copy the **Application (client) ID** and **Directory (tenant) ID**. You will put those in env vars later.

## 2. Add Graph application permissions and grant admin consent

1. In the app registration, open **API permissions → Add a permission → Microsoft Graph → Application permissions**.
2. Add:
   - `Mail.Send`
   - `Calendars.ReadWrite`
3. Click **Grant admin consent for Standard Computer**. Both permissions should show a green granted status.

These are application permissions, not delegated permissions. The scheduler runs as the app, not as a signed-in user.

## 3. Create a client secret and note the expiry

1. Open **Certificates & secrets → New client secret**.
2. Add a description and choose an expiry.
3. Copy the secret **Value** immediately. Entra shows it only once.
4. Write down the expiry date so you can rotate the secret before it stops working.

Do not put the secret in git, chat, or a screenshot.

## 4. Lock the app to the support mailbox

Application permissions in Entra can reach every mailbox unless you scope them in Exchange Online. Use one of the two methods below. Do not leave the app unscoped.

You need Exchange admin rights. Connect first:

```powershell
Install-Module ExchangeOnlineManagement
Connect-ExchangeOnline
```

### Option A: RBAC for Applications (preferred)

Replace the client ID and the service principal object ID with the values from the app's **Overview** and **Enterprise applications** pages.

```powershell
$AppId = "<GRAPH_CLIENT_ID>"
$SpObjectId = "<service-principal-object-id>"

New-ServicePrincipal -AppId $AppId -ObjectId $SpObjectId -DisplayName "Standard Scheduler"

New-ManagementScope -Name "StandardSchedulerSupportMailbox" `
  -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'support@standardcomputer.com'"

New-ManagementRoleAssignment -App $SpObjectId `
  -Role "Application Mail.Send" `
  -CustomResourceScope "StandardSchedulerSupportMailbox"

New-ManagementRoleAssignment -App $SpObjectId `
  -Role "Application Calendars.ReadWrite" `
  -CustomResourceScope "StandardSchedulerSupportMailbox"

Test-ServicePrincipalAuthorization -Identity $SpObjectId -Resource "support@standardcomputer.com"
```

RBAC for Applications replaces Application Access Policies. If you use this option, do not also leave unscoped `Mail.Send` or `Calendars.ReadWrite` grants in Entra, because those grants are additive and would still allow other mailboxes.

### Option B: Application Access Policy

Create a mail-enabled security group that contains only the support mailbox, then restrict the app to that group:

```powershell
New-ApplicationAccessPolicy `
  -AppId "<GRAPH_CLIENT_ID>" `
  -PolicyScopeGroupId "scheduler-support@standardcomputer.com" `
  -AccessRight RestrictAccess `
  -Description "Standard Scheduler can use only the support mailbox"

Test-ApplicationAccessPolicy -Identity "support@standardcomputer.com" -AppId "<GRAPH_CLIENT_ID>"
Test-ApplicationAccessPolicy -Identity "someone-else@standardcomputer.com" -AppId "<GRAPH_CLIENT_ID>"
```

The first test should be allowed. The second should be denied.

## 5. Optional: use a shared calendar that is not the default

If the support mailbox default calendar is enough, leave `GRAPH_CALENDAR_ID` empty.

To use another calendar on that mailbox:

1. Open Outlook on the web as the support mailbox, or use Graph Explorer with admin rights.
2. List calendars:

```http
GET https://graph.microsoft.com/v1.0/users/support@standardcomputer.com/calendars
```

3. Copy the `id` of the shared calendar you want.
4. Set `GRAPH_CALENDAR_ID` to that value.

You can also find a calendar ID from Outlook calendar settings, but the Graph `id` is the value the app needs.

## 6. Set the env vars

Set these on the published app and on any server that should send Outlook notices:

| Name | What to put there |
| --- | --- |
| `GRAPH_TENANT_ID` | Already set to the Standard Computer tenant ID. This is a public identifier, not a secret. |
| `GRAPH_CLIENT_ID` | Already set to the scheduler app client ID. This is a public identifier, not a secret. |
| `GRAPH_CLIENT_SECRET` | Client secret **Value** from Certificates & secrets. This is the only Graph secret. |
| `GRAPH_MAILBOX` | `support@standardcomputer.com` |
| `GRAPH_NOTIFY_TO` | `support@standardcomputer.com` |
| `GRAPH_CALENDAR_ID` | Leave empty for the default calendar |

If the client secret is missing, the app logs `Graph dispatch disabled` at startup and bookings still work.

See `.env.example` for the full list. Never commit a real secret.

## 7. Use the test button

1. Sign in at `/staff/login` with the staff password.
2. Open `/admin`.
3. Click **Send test notification**.
4. Check that `support@standardcomputer.com` received a test email, and that a **Graph test** event appeared on the support calendar.

The test event is labeled as a staff test and can be deleted. The customer is not invited.

If the button says the test failed, check:

- admin consent for both Graph permissions
- the client secret is current
- the mailbox scope allows `support@standardcomputer.com`
- the env vars are set on the running app

A failed Outlook send does not cancel the customer's booking.
