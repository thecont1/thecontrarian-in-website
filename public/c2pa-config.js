(() => {
  const siteKey = document.getElementById('c2pa-config')?.getAttribute('data-key') || '';
  const stripTransform = (image) => {
    const url = new URL(image.currentSrc || image.src, window.location.href);
    if ((url.hostname === 'thecontrarian.in' || url.hostname === 'www.thecontrarian.in') && url.pathname.startsWith('/library/')) {
      url.hostname = 'library.thecontrarian.in';
      url.pathname = url.pathname.replace(/^\/library/, '');
    }
    const transformedPath = url.pathname.match(/^\/cdn-cgi\/image\/[^/]+(\/.*)$/);
    if (transformedPath) url.pathname = transformedPath[1];
    ['w', 'q', 'f', 'width', 'height', 'quality', 'format', 'fit', 'auto'].forEach((key) => url.searchParams.delete(key));
    return url.href;
  };
  window.C2PAEmbedConfig = {
    key: siteKey,
    selector: 'img[data-c2pa], .post-body img, .post-hero img, .album-item img, .notebook-wrapper img, .project-layout img, .datastory-layout img, .code-layout img, .thread-layout img, .timeline-layout img, .photogallery-oneup .gallery-item img, .photogallery-grid .gallery-item img, .about-images img',
    resolveImageUrl: stripTransform,
    showUnverified: false,
    badge: { position: 'top-right' },
    metadata: true,
  };
})();