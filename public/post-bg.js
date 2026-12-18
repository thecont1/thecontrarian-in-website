(() => {
  const article = document.querySelector('.simple-post');
  const bg = article?.getAttribute('data-bg') || '#ffffff';
  document.documentElement.setAttribute('data-bg', bg);
  document.body.setAttribute('data-bg', bg);
  document.documentElement.style.setProperty('--page-bg', bg);
  document.body.style.setProperty('--page-bg', bg);
})();