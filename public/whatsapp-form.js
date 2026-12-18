(() => {
  const form = document.getElementById('wa-form');
  const messageInput = document.getElementById('wa-message');
  const PHONE_NUMBER = '919980129770';

  if (form && messageInput) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = encodeURIComponent(messageInput.value);
      if (!text) return;
      window.open(`https://wa.me/${PHONE_NUMBER}?text=${text}`, '_blank');
    });
  }
})();