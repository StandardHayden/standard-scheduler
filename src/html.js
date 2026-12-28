export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function layout({ title, body, extraHead = '' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} · Standard Scheduler</title>
  <link rel="stylesheet" href="/css/app.css">
  ${extraHead}
</head>
<body>
  <header class="top">
    <a class="brand" href="/">
      <span class="mark">SC</span>
      <span>
        <strong>Standard Scheduler</strong>
        <small>Standard Computer · dental office IT</small>
      </span>
    </a>
    <nav>
      <a href="/">Book</a>
      <a href="/tech">Tech</a>
      <a href="/admin">Admin</a>
    </nav>
  </header>
  <main>${body}</main>
  <footer>Times shown in America/Chicago</footer>
</body>
</html>`;
}

export function bookingLayout({ title, body, extraHead = '' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <link rel="stylesheet" href="/css/app.css">
  ${extraHead}
</head>
<body class="booking-body">
  ${body}
</body>
</html>`;
}

export function locationLabel(type) {
  return {
    phone: 'Phone',
    teams: 'Microsoft Teams',
    'on-site': 'On-site',
    remote: 'Remote',
  }[type] || type;
}

export function formatDuration(minutes) {
  const total = Number(minutes) || 0;
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours && mins) return `${hours} hr ${mins} min`;
  if (hours) return hours === 1 ? '1 hr' : `${hours} hr`;
  return `${mins} min`;
}
