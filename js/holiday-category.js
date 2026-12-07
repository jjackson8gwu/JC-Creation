fetch('/.netlify/functions/holiday-checkout', { cache: 'no-store' })
  .then(response => response.ok ? response.json() : null)
  .then(state => {
    if (state?.available === true && state.shippingAvailable === true) {
      document.querySelectorAll('[data-holiday-live]').forEach(link => link.style.removeProperty('display'));
    }
  }).catch(() => {});
