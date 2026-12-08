(() => {
  'use strict';
  const toggle = document.getElementById('holiday-menu-toggle');
  const menu = document.getElementById('holiday-store-menu');
  const overlay = document.getElementById('holiday-menu-overlay');
  const close = document.getElementById('holiday-menu-close');
  if (!toggle || !menu || !overlay || !close) return;

  function setOpen(open, nextFocus = toggle) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.classList.toggle('active', open);
    menu.classList.toggle('active', open);
    overlay.classList.toggle('active', open);
    document.body.classList.toggle('holiday-menu-open', open);
    if (open) {
      menu.inert = false;
      close.focus();
    } else {
      (nextFocus || toggle).focus();
      menu.inert = true;
    }
  }
  toggle.addEventListener('click', () => setOpen(menu.inert));
  close.addEventListener('click', () => setOpen(false));
  overlay.addEventListener('click', () => setOpen(false));
  menu.addEventListener('click', (event) => {
    const anchor = event.target.closest('a');
    const id = anchor?.getAttribute('href');
    if (!id?.startsWith('#')) return;
    const target = document.getElementById(id.slice(1));
    if (target) target.tabIndex = -1;
    setOpen(false, target);
  });
  document.addEventListener('keydown', (event) => {
    if (!menu.inert && event.key === 'Escape') setOpen(false);
  });
})();
