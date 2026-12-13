import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMap } from '@vis.gl/react-google-maps';

export interface MapOverlayMarkerProps {
  position: { lat: number; lng: number };
  zIndex?: number;
  anchor?: 'bottom' | 'center';
  interactive?: boolean;
  title?: string;
  children: React.ReactNode;
}

/**
 * Renders a React DOM marker anchored to a LatLng using google.maps.OverlayView.
 * Unlike AdvancedMarker (which requires a mapId and disables client-side MapTypeStyle),
 * OverlayView works natively with client-side map styles (e.g. hiding commercial POIs
 * while keeping landmarks) without using the deprecated google.maps.Marker class.
 */
export const MapOverlayMarker: React.FC<MapOverlayMarkerProps> = ({
  position,
  zIndex = 10,
  anchor = 'bottom',
  interactive = true,
  title,
  children,
}) => {
  const map = useMap();
  const [container] = useState<HTMLDivElement | null>(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.style.position = 'absolute';
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.visibility = 'hidden';
    el.style.willChange = 'left, top';
    return el;
  });

  const posRef = useRef(position);
  posRef.current = position;

  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;

  const overlayRef = useRef<google.maps.OverlayView | null>(null);

  useEffect(() => {
    if (!container) return;
    container.style.zIndex = String(zIndex);
    container.style.transform =
      anchor === 'center' ? 'translate(-50%, -50%)' : 'translate(-50%, -100%)';
    container.style.pointerEvents = interactive ? 'auto' : 'none';
    if (title) {
      container.title = title;
    } else {
      container.removeAttribute('title');
    }
  }, [container, zIndex, anchor, interactive, title]);

  useEffect(() => {
    if (!map || !container || typeof google === 'undefined' || !google.maps?.OverlayView) {
      return;
    }

    class ReactMarkerOverlay extends google.maps.OverlayView {
      override onAdd(): void {
        const panes = this.getPanes();
        if (!panes) return;
        panes.overlayMouseTarget.appendChild(container);
        if (interactiveRef.current) {
          google.maps.OverlayView.preventMapHitsFrom(container);
        }
      }

      override draw(): void {
        const projection = this.getProjection();
        const pos = posRef.current;
        if (!projection || !pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) {
          container.style.visibility = 'hidden';
          return;
        }
        const pixel = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(pos.lat, pos.lng)
        );
        if (!pixel) return;
        container.style.left = `${pixel.x}px`;
        container.style.top = `${pixel.y}px`;
        container.style.visibility = 'visible';
      }

      override onRemove(): void {
        container.style.visibility = 'hidden';
        if (container.parentNode) {
          container.parentNode.removeChild(container);
        }
      }
    }

    const overlay = new ReactMarkerOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, container]);

  const posLat = position?.lat;
  const posLng = position?.lng;
  useEffect(() => {
    overlayRef.current?.draw();
  }, [posLat, posLng]);

  if (!container || !position || !Number.isFinite(position.lat) || !Number.isFinite(position.lng)) {
    return null;
  }
  return createPortal(children, container);
};
