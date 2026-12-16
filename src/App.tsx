import React, { useEffect } from 'react';
import { UkTransportMap } from './components/UkTransportMap';

export default function App() {
  useEffect(() => {
    // Resolve absolute canonical and OpenGraph URLs for social scrapers and shared links
    const origin = window.location.origin;
    const canonicalHref = origin + window.location.pathname;
    let canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.rel = 'canonical';
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.href = canonicalHref;

    let ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrl) {
      ogUrl = document.createElement('meta');
      ogUrl.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrl);
    }
    ogUrl.content = canonicalHref;

    const ogImg = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
    if (ogImg && ogImg.getAttribute('content')?.startsWith('/')) {
      ogImg.content = `${origin}/og-preview.jpg`;
    }
    const twImg = document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]');
    if (twImg && twImg.getAttribute('content')?.startsWith('/')) {
      twImg.content = `${origin}/og-preview.jpg`;
    }
  }, []);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100">
      <main className="relative flex-1 w-full overflow-hidden">
        <UkTransportMap />
      </main>
    </div>
  );
}
