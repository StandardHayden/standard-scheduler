const card = document.querySelector('.calendly-card');
if (card) {
  const tech = card.dataset.tech;
  const eventSlug = card.dataset.event;
  const picker = document.getElementById('picker-pane');
  const slotsPane = document.getElementById('slots-pane');
  const formPane = document.getElementById('form-pane');
  const slotList = document.getElementById('slot-list');
  const confirmBtn = document.getElementById('confirm-slot');
  const startField = document.getElementById('start-field');
  const chosenWhen = document.getElementById('chosen-when');
  const tzNow = document.getElementById('tz-now');
  let selectedSlot = null;

  function show(pane) {
    picker.classList.add('hidden');
    slotsPane.classList.add('hidden');
    formPane.classList.add('hidden');
    pane.classList.remove('hidden');
  }

  function tick() {
    tzNow.textContent = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date()) + ' local time';
  }
  tick();
  setInterval(tick, 30000);

  card.querySelectorAll('.pick-day.open').forEach((button) => {
    button.addEventListener('click', async () => {
      card.querySelectorAll('.pick-day.open').forEach((el) => el.classList.remove('selected'));
      button.classList.add('selected');
      const date = button.dataset.date;
      const response = await fetch(`/api/book/${tech}/${eventSlug}/slots?date=${date}`);
      const data = await response.json();
      document.getElementById('slots-heading').textContent = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Chicago',
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }).format(new Date(`${date}T12:00:00`));
      slotList.innerHTML = '';
      selectedSlot = null;
      confirmBtn.classList.add('hidden');
      (data.slots || []).forEach((slot) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'slot';
        btn.textContent = slot.label;
        btn.addEventListener('click', () => {
          slotList.querySelectorAll('.slot').forEach((el) => el.classList.remove('selected'));
          btn.classList.add('selected');
          selectedSlot = slot;
          confirmBtn.classList.remove('hidden');
        });
        slotList.appendChild(btn);
      });
      if (!(data.slots || []).length) {
        slotList.innerHTML = '<p class="muted">No times left on this day.</p>';
      }
      show(slotsPane);
    });
  });

  confirmBtn.addEventListener('click', () => {
    if (!selectedSlot) return;
    startField.value = selectedSlot.start;
    chosenWhen.textContent = `${selectedSlot.label} Central Time`;
    show(formPane);
  });

  document.getElementById('back-to-cal').addEventListener('click', () => show(picker));
  document.getElementById('back-to-slots').addEventListener('click', () => show(slotsPane));
}
