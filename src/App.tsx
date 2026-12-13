import React, { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AlertTriangle } from 'lucide-react';
import { UkTransportMap } from './components/UkTransportMap';

const API_KEY =
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY ||
  process.env.GOOGLE_MAPS_PLATFORM_KEY ||
  '';

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const hasValidKey =
    Boolean(API_KEY) &&
    API_KEY !== 'YOUR_API_KEY' &&
    API_KEY !== 'MY_GOOGLE_MAPS_KEY';

  useEffect(() => {
    const handleQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);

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

    return () =>
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  if (!hasValidKey) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-100 p-6 text-slate-900">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-amber-600 font-semibold">
            <AlertTriangle className="h-5 w-5" />
            <span>Map Configuration Required</span>
          </div>
          <p className="text-sm text-slate-600">
            Configure <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">VITE_GOOGLE_MAPS_API_KEY</code> in
            your deployment environment to load the BJStudio UK Transport Map.
          </p>
        </div>
      </div>
    );
  }

  return (
    <APIProvider apiKey={API_KEY} version="weekly" language="en" region="GB">
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100">
        {quotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs text-center sticky top-0 z-50">
            <span>
              Map tile service quota temporarily reached. Please try again shortly or contact the site administrator.
            </span>
          </div>
        )}
        <main className="relative flex-1 w-full overflow-hidden">
          <UkTransportMap />
        </main>
      </div>
    </APIProvider>
  );
}
