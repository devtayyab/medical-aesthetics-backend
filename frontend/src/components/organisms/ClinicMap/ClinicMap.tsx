import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Clinic } from '@/types';
import { useNavigate } from 'react-router-dom';
import {
  isGoogleMapsAuthFailed,
  loadGoogleMaps,
  markGoogleMapsAuthFailed,
  onGoogleMapsAuthFailure,
} from '@/utils/googleMaps';

interface ClinicMapProps {
  clinics: Clinic[];
  /** Fallback center when no clinic has coordinates. Defaults to Athens. */
  center?: [number, number];
  zoom?: number;
}

// Athens city centre (Syntagma)
export const ATHENS_CENTER: [number, number] = [37.9755, 23.7348];

const hasCoords = (c: Clinic) => {
  const lat = Number(c.latitude);
  const lng = Number(c.longitude);
  // 0/0 (missing data) would put the map in the sea off Africa
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
};

/**
 * The clinics the map opens on. Every clinic keeps its pin, but when some are in Attica the
 * view is fitted to those only: fitting to Athens + Thessaloniki + Cyprus together centres the
 * map over the sea / Turkey, far from where almost all customers are.
 */
const clinicsToOpenOn = (located: Clinic[]): Clinic[] => {
  const nearAthens = located.filter(
    (c) => Math.abs(Number(c.latitude) - ATHENS_CENTER[0]) <= 0.6 && Math.abs(Number(c.longitude) - ATHENS_CENTER[1]) <= 0.75,
  );
  return nearAthens.length > 0 ? nearAthens : located;
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));

// Clean inline SVG marker pin for Leaflet so it never depends on external marker PNG URLs
const createClinicPinIcon = () =>
  L.divIcon({
    className: 'bd-leaflet-pin',
    html: `<div style="width:28px;height:36px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.35));">
      <svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M14 0C6.268 0 0 6.268 0 14C0 24.5 14 36 14 36C14 36 28 24.5 28 14C28 6.268 21.732 0 14 0Z" fill="#0F172A"/>
        <circle cx="14" cy="14" r="5.5" fill="#CBFF38"/>
      </svg>
    </div>`,
    iconSize: [28, 36],
    iconAnchor: [14, 36],
    popupAnchor: [0, -34],
  });

export const ClinicMap: React.FC<ClinicMapProps> = ({
  clinics,
  center = ATHENS_CENTER,
  zoom = 11,
}) => {
  const navigate = useNavigate();
  const googleContainerRef = useRef<HTMLDivElement>(null);
  const leafletContainerRef = useRef<HTMLDivElement>(null);
  const googleMapRef = useRef<any>(null);
  const googleMarkersRef = useRef<any[]>([]);
  const infoWindowRef = useRef<any>(null);
  const leafletMapRef = useRef<L.Map | null>(null);
  const leafletMarkersRef = useRef<L.Marker[]>([]);
  const wrapperRef = useRef<HTMLDivElement>(null);
  /** Re-measures the active map and fits it to its pins again. */
  const refitRef = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState<'loading' | 'google' | 'leaflet'>(() =>
    isGoogleMapsAuthFailed() ? 'leaflet' : 'loading',
  );
  const isGreek = typeof window === 'undefined' || localStorage.getItem('preferredLang') !== 'en';

  // 1. Try Google Maps JS; immediately fall back to multi-pin Leaflet on any auth/API/billing error
  useEffect(() => {
    if (isGoogleMapsAuthFailed()) {
      setStatus('leaflet');
      return;
    }

    let cancelled = false;
    let observer: MutationObserver | null = null;

    const triggerFallback = () => {
      if (cancelled) return;
      markGoogleMapsAuthFailed();
      googleMarkersRef.current.forEach((m) => m.setMap(null));
      googleMarkersRef.current = [];
      googleMapRef.current = null;
      setStatus('leaflet');
    };

    const unsubscribeAuth = onGoogleMapsAuthFailure(triggerFallback);

    // Watch for Google Maps' inline "Oops! Something went wrong." error overlay (.gm-err-container)
    if (googleContainerRef.current && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        const el = googleContainerRef.current;
        if (!el) return;
        if (el.querySelector('.gm-err-container, .gm-err-content')) {
          triggerFallback();
        }
      });
      observer.observe(googleContainerRef.current, { childList: true, subtree: true });
    }

    loadGoogleMaps()
      .then((google) => {
        if (cancelled || !googleContainerRef.current || isGoogleMapsAuthFailed()) return;
        googleMapRef.current = new google.maps.Map(googleContainerRef.current, {
          center: { lat: center[0], lng: center[1] },
          zoom,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: 'cooperative',
          clickableIcons: false,
        });
        infoWindowRef.current = new google.maps.InfoWindow();
        setStatus('google');
      })
      .catch(() => {
        if (!cancelled) setStatus('leaflet');
      });

    return () => {
      cancelled = true;
      unsubscribeAuth();
      observer?.disconnect();
      googleMarkersRef.current.forEach((m) => m.setMap(null));
      googleMarkersRef.current = [];
      googleMapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Render Google Maps markers when Google Maps JS is healthy
  useEffect(() => {
    const map = googleMapRef.current;
    const google = (window as any).google;
    if (status !== 'google' || !map || !google?.maps) return;

    googleMarkersRef.current.forEach((m) => m.setMap(null));
    googleMarkersRef.current = [];

    const located = clinics.filter(hasCoords);
    const bounds = new google.maps.LatLngBounds();

    located.forEach((clinic) => {
      const position = { lat: Number(clinic.latitude), lng: Number(clinic.longitude) };
      const marker = new google.maps.Marker({ position, map, title: clinic.name || '' });
      marker.addListener('click', () => {
        const btnId = `map-btn-${clinic.id}`;
        infoWindowRef.current?.setContent(`
          <div style="padding:2px 4px;min-width:140px;font-family:inherit">
            <div style="font-weight:800;font-size:14px;margin-bottom:2px">${escapeHtml(clinic.name || '')}</div>
            <div style="font-size:11px;color:#666;margin-bottom:8px">${escapeHtml(clinic.address?.city || '')}</div>
            <button id="${btnId}" style="width:100%;padding:6px;background:#000;color:#fff;border:none;border-radius:6px;font-weight:700;font-size:11px;cursor:pointer">
              ${isGreek ? 'Προβολή κλινικής' : 'View clinic'}
            </button>
          </div>`);
        infoWindowRef.current?.open({ anchor: marker, map });
        google.maps.event.addListenerOnce(infoWindowRef.current, 'domready', () => {
          const btn = document.getElementById(btnId);
          if (btn) btn.onclick = () => navigate(`/clinic/${clinic.id}`);
        });
      });
      googleMarkersRef.current.push(marker);
    });
    const focus = clinicsToOpenOn(located);
    focus.forEach((clinic) => bounds.extend({ lat: Number(clinic.latitude), lng: Number(clinic.longitude) }));

    const fit = () => {
      if (focus.length > 1) {
        map.fitBounds(bounds, 48);
      } else if (focus.length === 1) {
        map.setCenter(bounds.getCenter());
        map.setZoom(14);
      } else {
        map.setCenter({ lat: center[0], lng: center[1] });
        map.setZoom(zoom);
      }
    };
    fit();
    refitRef.current = () => {
      google.maps.event.trigger(map, 'resize');
      fit();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinics, status, center?.[0], center?.[1], zoom, navigate]);

  // 3. Render interactive Leaflet + OpenStreetMap multi-pin fallback whenever Google Maps is unavailable
  useEffect(() => {
    if (status !== 'leaflet' || !leafletContainerRef.current) return;

    if (!leafletMapRef.current) {
      const map = L.map(leafletContainerRef.current, {
        center: [center[0], center[1]],
        zoom,
        zoomControl: true,
        scrollWheelZoom: false,
      });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);
      leafletMapRef.current = map;
      // Ensure correct sizing if container was initially hidden/resized (e.g. mobile drawer)
      setTimeout(() => map.invalidateSize(), 150);
    }

    const map = leafletMapRef.current;
    leafletMarkersRef.current.forEach((m) => m.remove());
    leafletMarkersRef.current = [];

    const located = clinics.filter(hasCoords);
    const pinIcon = createClinicPinIcon();
    const latLngs: L.LatLngExpression[] = clinicsToOpenOn(located).map(
      (c) => [Number(c.latitude), Number(c.longitude)] as L.LatLngExpression,
    );

    located.forEach((clinic) => {
      const lat = Number(clinic.latitude);
      const lng = Number(clinic.longitude);

      const btnId = `leaflet-map-btn-${clinic.id}`;
      const marker = L.marker([lat, lng], { icon: pinIcon, title: clinic.name || '' }).addTo(map);
      marker.bindPopup(`
        <div style="padding:2px 2px;min-width:150px;font-family:inherit">
          <div style="font-weight:800;font-size:13px;color:#0f172a;margin-bottom:2px">${escapeHtml(clinic.name || '')}</div>
          <div style="font-size:11px;color:#64748b;margin-bottom:8px">${escapeHtml(clinic.address?.city || '')}</div>
          <button id="${btnId}" style="width:100%;padding:6px 10px;background:#0f172a;color:#CBFF38;border:none;border-radius:6px;font-weight:800;font-size:11px;cursor:pointer">
            ${isGreek ? 'Προβολή κλινικής' : 'View clinic'}
          </button>
        </div>
      `);
      marker.on('popupopen', () => {
        const btn = document.getElementById(btnId);
        if (btn) btn.onclick = () => navigate(`/clinic/${clinic.id}`);
      });
      leafletMarkersRef.current.push(marker);
    });

    const fit = () => {
      if (latLngs.length > 1) {
        map.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36] });
      } else if (latLngs.length === 1) {
        map.setView(latLngs[0], 14);
      } else {
        map.setView([center[0], center[1]], zoom);
      }
    };
    fit();
    refitRef.current = () => {
      map.invalidateSize();
      fit();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinics, status, center?.[0], center?.[1], zoom, navigate, isGreek]);

  // The map is often mounted inside a box that is still growing (the treatment page animates
  // its width from 0). A map measured at that moment stays grey over the rest of the box, so
  // whenever the box changes size the map is re-measured and re-centred on its pins.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (el.clientWidth > 0 && el.clientHeight > 0) refitRef.current?.();
      });
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  // Clean up Leaflet instance on unmount
  useEffect(() => {
    return () => {
      leafletMarkersRef.current.forEach((m) => m.remove());
      leafletMarkersRef.current = [];
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
    };
  }, []);

  return (
    <div ref={wrapperRef} className="w-full h-full min-h-[300px] relative z-0 overflow-hidden">
      {status !== 'leaflet' && (
        <div
          ref={googleContainerRef}
          className="w-full h-full min-h-[300px] bg-gray-100"
          style={{ height: '100%', width: '100%' }}
        />
      )}
      {status === 'leaflet' && (
        <div
          ref={leafletContainerRef}
          className="w-full h-full min-h-[300px] bg-gray-100"
          style={{ height: '100%', width: '100%' }}
        />
      )}
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-100 text-[11px] font-bold uppercase tracking-widest text-gray-400 text-center px-6">
          {isGreek ? 'Φόρτωση χάρτη...' : 'Loading map...'}
        </div>
      )}
    </div>
  );
};
