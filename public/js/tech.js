document.querySelectorAll('[data-copy]').forEach((button) => {
  button.addEventListener('click', async () => {
    const path = button.getAttribute('data-copy');
    const url = new URL(path, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(url);
      button.textContent = 'Copied';
    } catch {
      window.prompt('Copy this link', url);
    }
  });
});
