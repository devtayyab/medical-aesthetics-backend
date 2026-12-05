/**
 * Loads the Google Maps JavaScript API once, using VITE_GOOGLE_MAPS_API_KEY.
 * Resolves with the global `google` object, and tracks global auth/billing failures
 * across all map instances so no component ever gets stuck showing "Oops! Something went wrong."
 */
let loader: Promise<any> | null = null;
let authFailed = false;
const authFailureListeners = new Set<() => void>();

export const isGoogleMapsAuthFailed = (): boolean => authFailed;

export const markGoogleMapsAuthFailed = (): void => {
  if (authFailed) return;
  authFailed = true;
  loader = null;
  authFailureListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
};

export const onGoogleMapsAuthFailure = (cb: () => void): (() => void) => {
  if (authFailed) {
    cb();
    return () => {};
  }
  authFailureListeners.add(cb);
  return () => {
    authFailureListeners.delete(cb);
  };
};

if (typeof window !== 'undefined') {
  const w = window as any;
  const existing = w.gm_authFailure;
  w.gm_authFailure = () => {
    markGoogleMapsAuthFailed();
    if (typeof existing === 'function') existing();
  };
}

export const loadGoogleMaps = (): Promise<any> => {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (authFailed) return Promise.reject(new Error('Google Maps authentication failed'));
  const w = window as any;
  if (w.google?.maps?.Map) return Promise.resolve(w.google);
  if (loader) return loader;

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  if (!apiKey) {
    console.warn('[Maps] VITE_GOOGLE_MAPS_API_KEY is not set; using fallback map.');
    return Promise.reject(new Error('Missing VITE_GOOGLE_MAPS_API_KEY'));
  }

  const language = (() => {
    try {
      return localStorage.getItem('preferredLang') === 'en' ? 'en' : 'el';
    } catch {
      return 'el';
    }
  })();

  loader = new Promise((resolve, reject) => {
    const callbackName = '__bdGoogleMapsReady';
    w[callbackName] = () => {
      delete w[callbackName];
      if (authFailed) {
        reject(new Error('Google Maps authentication failed'));
        return;
      }
      resolve(w.google);
    };
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&region=GR&language=${language}&callback=${callbackName}`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      loader = null;
      reject(new Error('Google Maps failed to load'));
    };
    document.head.appendChild(script);
  });
  return loader;
};
