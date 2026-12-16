import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMapContext } from '../lib/mapContext';

interface MapOverlayMarkerProps {
  position: { lat: number; lng: number };
  zIndex?: number;
  anchor?: 'bottom' | 'center';
  interactive?: boolean;
  title?: string;
  children: React.ReactNode;
}

/**
 * Lightweight React portal marker projected smoothly onto the MapLibre viewport via
 * map.project([lng, lat]). Reserved strictly for small counts (selected pin, tooltips,
 * airport badges, clustered pins) — bulk datasets use GPU MapLibre native layers.
 */
export const MapOverlayMarker: React.FC<MapOverlayMarkerProps> = ({
  position,
  zIndex = 20,
  anchor = 'bottom',
  interactive = true,
  title,
  children,
}) => {
  const { map, overlayRoot } = useMapContext();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const posRef = useRef(position);
  posRef.current = position;
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;

  useEffect(() => {
    if (!map || !overlayRoot) return;

    const div = document.createElement('div');
    div.style.position = 'absolute';
    div.style.left = '0';
    div.style.top = '0';
    div.style.willChange = 'transform';
    div.style.zIndex = String(zIndex);
    div.style.pointerEvents = interactive ? 'auto' : 'none';
    if (title) div.title = title;

    overlayRoot.appendChild(div);
    setContainer(div);

    const updatePosition = () => {
      const pt = map.project([posRef.current.lng, posRef.current.lat]);
      const x = Math.round(pt.x);
      const y = Math.round(pt.y);
      const offset = anchorRef.current === 'center' ? 'translate(-50%, -50%)' : 'translate(-50%, -100%)';
      div.style.transform = `translate3d(${x}px, ${y}px, 0) ${offset}`;
    };

    updatePosition();
    map.on('move', updatePosition);
    map.on('zoom', updatePosition);
    map.on('resize', updatePosition);

    return () => {
      map.off('move', updatePosition);
      map.off('zoom', updatePosition);
      map.off('resize', updatePosition);
      if (div.parentNode) {
        div.parentNode.removeChild(div);
      }
      setContainer(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, overlayRoot]);

  useEffect(() => {
    if (!container || !map) return;
    container.style.zIndex = String(zIndex);
    container.style.pointerEvents = interactive ? 'auto' : 'none';
    if (title) {
      container.title = title;
    } else {
      container.removeAttribute('title');
    }
    const pt = map.project([position.lng, position.lat]);
    const x = Math.round(pt.x);
    const y = Math.round(pt.y);
    const offset = anchor === 'center' ? 'translate(-50%, -50%)' : 'translate(-50%, -100%)';
    container.style.transform = `translate3d(${x}px, ${y}px, 0) ${offset}`;
  }, [container, map, position.lat, position.lng, zIndex, anchor, interactive, title]);

  if (!container) return null;
  return createPortal(children, container);
};
