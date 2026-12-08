(() => {
  'use strict';
  const toggle = document.getElementById('holiday-menu-toggle');
  const menu = document.getElementById('holiday-store-menu');
  const overlay = document.getElementById('holiday-menu-overlay');
  if (!toggle || !menu || !overlay) return;
  const links = Array.from(menu.querySelectorAll('nav a'));

  function setOpen(open, nextFocus = toggle) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.classList.toggle('active', open);
    menu.classList.toggle('active', open);
    overlay.classList.toggle('active', open);
    document.body.classList.toggle('holiday-menu-open', open);
    if (open) {
      menu.inert = false;
      links[0]?.focus({ preventScroll: true });
    } else {
      (nextFocus || toggle).focus();
      menu.inert = true;
    }
  }
  toggle.addEventListener('click', () => setOpen(menu.inert));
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
    if (menu.inert) return;
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key !== 'Tab' || !links.length) return;
    const first = links[0], last = links[links.length - 1];
    if (event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });
})();
