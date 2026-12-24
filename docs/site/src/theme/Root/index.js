import React, { useEffect } from 'react';

export default function Root({ children }) {
  useEffect(() => {
    const prepareImages = () => {
      document.querySelectorAll('.markdown img:not(a img)').forEach((image) => {
        if (!image.hasAttribute('tabindex')) image.tabIndex = 0;
        if (!image.hasAttribute('role')) image.setAttribute('role', 'button');
        if (!image.hasAttribute('aria-label')) {
          image.setAttribute('aria-label', `Enlarge image: ${image.alt || 'Image'}`);
        }
      });
    };
    const handleKey = (event) => {
      if ((event.key === 'Enter' || event.key === ' ') &&
          event.target.matches('.markdown img[role="button"]')) {
        event.preventDefault();
        event.target.click();
      }
    };
    const observer = new MutationObserver(prepareImages);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('keydown', handleKey);
    prepareImages();
    return () => {
      observer.disconnect();
      document.removeEventListener('keydown', handleKey);
    };
  }, []);
  return children;
}
