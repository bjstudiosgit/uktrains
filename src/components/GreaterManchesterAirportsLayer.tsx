import React, { useEffect } from 'react';
import { useMap } from '@vis.gl/react-google-maps';
import {
  GREATER_MANCHESTER_AIRPORTS,
  type GreaterManchesterAirport,
  type GreaterManchesterAirportId,
} from '../data/greaterManchesterAirports';
import { MapOverlayMarker } from './MapOverlayMarker';

export interface AirportPinIconProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  selected?: boolean;
  international?: boolean;
  className?: string;
}

/**
 * Distinct aviation indigo/slate badge with crisp aircraft glyph for Greater Manchester airports.
 */
export const AirportPinIcon: React.FC<AirportPinIconProps> = ({
  size = 'md',
  selected = false,
  international = true,
  className = '',
}) => {
  const dims =
    size === 'xs'
      ? 'h-4 w-4'
      : size === 'sm'
        ? 'h-5 w-5'
        : size === 'lg'
          ? 'h-8 w-8'
          : 'h-7 w-7';

  const fill = selected
    ? '#1e1b4b'
    : international
      ? '#3730a3'
      : '#0f766e';
  const stroke = selected ? '#0f172a' : '#ffffff';

  return (
    <span className={`relative inline-flex items-center justify-center ${dims} ${className}`}>
      <svg
        viewBox="0 0 26 26"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="h-full w-full"
      >
        <circle
          cx="13"
          cy="13"
          r="11"
          fill={fill}
          stroke={stroke}
          strokeWidth={selected ? '2.2' : '1.8'}
        />
        {/* Clean top-down aircraft silhouette */}
        <path
          d="M13 5.5L14.4 10.6L19.6 13.4V15.1L14.4 13.7L14.1 17.6L16.3 19.2V20.5L13 19.5L9.7 20.5V19.2L11.9 17.6L11.6 13.7L6.4 15.1V13.4L11.6 10.6L13 5.5Z"
          fill="#ffffff"
        />
      </svg>
    </span>
  );
};

export interface GreaterManchesterAirportsLayerProps {
  visible: boolean;
  mapZoom: number;
  selectedAirportId: GreaterManchesterAirportId | '';
  hoveredAirportId: GreaterManchesterAirportId | null;
  onSelectAirport: (id: GreaterManchesterAirportId) => void;
  onHoverAirport: (id: GreaterManchesterAirportId | null) => void;
}

/**
 * Renders Manchester Airport (MAN / EGCC) and City Airport Manchester Barton (EGCB):
 * - Exact UK AIP runway geometry polylines (dark asphalt casing + crisp dashed white centreline)
 * - Clickable aviation markers with IATA/ICAO tags and hover tooltips
 */
export const GreaterManchesterAirportsLayer: React.FC<GreaterManchesterAirportsLayerProps> = ({
  visible,
  mapZoom,
  selectedAirportId,
  hoveredAirportId,
  onSelectAirport,
  onHoverAirport,
}) => {
  const map = useMap();

  useEffect(() => {
    if (!map || !visible || typeof google === 'undefined' || !google.maps?.Polyline) {
      return;
    }

    const polylines: google.maps.Polyline[] = [];
    const showDashedCenterline = mapZoom >= 11.5;

    for (const airport of GREATER_MANCHESTER_AIRPORTS) {
      const isSelected = selectedAirportId === airport.id;
      const isInternational = airport.category === 'International Airport';
      const baseWeight = isInternational
        ? mapZoom >= 13
          ? 7
          : mapZoom >= 11
            ? 5
            : 3.5
        : mapZoom >= 13.5
          ? 5
          : mapZoom >= 11.5
            ? 3.5
            : 2.5;

      for (const rwy of airport.runways) {
        const path = rwy.endpoints.map((p) => ({ lat: p.lat, lng: p.lng }));

        // Runway surface casing
        const runwayLine = new google.maps.Polyline({
          map,
          path,
          clickable: true,
          zIndex: isSelected ? 42 : 34,
          strokeColor: isInternational ? '#1e1b4b' : '#115e59',
          strokeOpacity: isSelected ? 0.95 : 0.82,
          strokeWeight: baseWeight,
        });
        runwayLine.addListener('click', () => onSelectAirport(airport.id));
        polylines.push(runwayLine);

        // Crisp white runway centreline markings when zoomed in
        if (showDashedCenterline) {
          const dashSymbol: google.maps.Symbol = {
            path: 'M 0,-1 0,1',
            strokeOpacity: 0.92,
            strokeColor: '#ffffff',
            strokeWeight: Math.max(1.2, baseWeight * 0.28),
            scale: 2.2,
          };
          const centerLine = new google.maps.Polyline({
            map,
            path,
            clickable: false,
            zIndex: isSelected ? 43 : 35,
            strokeOpacity: 0,
            icons: [
              {
                icon: dashSymbol,
                offset: '0',
                repeat: '12px',
              },
            ],
          });
          polylines.push(centerLine);
        }
      }
    }

    return () => {
      for (const pl of polylines) {
        pl.setMap(null);
      }
    };
  }, [map, visible, mapZoom, selectedAirportId, onSelectAirport]);

  if (!visible) return null;

  const hoveredAirport: GreaterManchesterAirport | null = hoveredAirportId
    ? GREATER_MANCHESTER_AIRPORTS.find((a) => a.id === hoveredAirportId) ?? null
    : null;

  return (
    <>
      {GREATER_MANCHESTER_AIRPORTS.map((airport) => {
        const isSelected = selectedAirportId === airport.id;
        const isHovered = hoveredAirportId === airport.id;
        const isInternational = airport.category === 'International Airport';
        const badgeText = airport.iata
          ? `${airport.shortName} (${airport.iata})`
          : `${airport.shortName} (${airport.icao})`;

        return (
          <MapOverlayMarker
            key={`gm-airport-${airport.id}`}
            position={airport.center}
            anchor="center"
            zIndex={isSelected ? 75 : isHovered ? 70 : 54}
          >
            <button
              type="button"
              title={`${airport.name} (${airport.iata ? `${airport.iata} / ` : ''}${airport.icao}) · ${airport.borough}`}
              aria-label={`Inspect ${airport.name}`}
              onMouseEnter={() => onHoverAirport(airport.id)}
              onMouseLeave={() =>
                onHoverAirport(hoveredAirportId === airport.id ? null : hoveredAirportId)
              }
              onClick={(e) => {
                e.stopPropagation();
                onSelectAirport(airport.id);
              }}
              className={`group flex items-center gap-1.5 rounded-full border bg-white/95 py-0.5 pl-0.5 pr-2 shadow-md backdrop-blur-xs transition-transform duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 ${
                isSelected
                  ? 'scale-105 border-indigo-900 ring-2 ring-indigo-500/35'
                  : isHovered
                    ? 'scale-105 border-slate-400'
                    : 'border-slate-300/90 hover:scale-105'
              }`}
            >
              <AirportPinIcon
                size={isSelected ? 'md' : 'sm'}
                selected={isSelected}
                international={isInternational}
              />
              <span className="whitespace-nowrap text-[11px] font-bold tracking-tight text-slate-900">
                {badgeText}
              </span>
            </button>
          </MapOverlayMarker>
        );
      })}

      {hoveredAirport && (
        <MapOverlayMarker
          position={hoveredAirport.center}
          anchor="bottom"
          interactive={false}
          zIndex={80}
        >
          <div className="mb-5 max-w-[260px] rounded-lg border border-slate-200 bg-white/98 px-2.5 py-1.5 text-[11px] leading-tight text-slate-800 shadow-lg">
            <div className="flex items-baseline gap-1.5">
              <span className="font-bold text-slate-950">{hoveredAirport.name}</span>
              <span className="font-mono text-[10px] font-bold text-indigo-800">
                {hoveredAirport.iata ? `${hoveredAirport.iata}/${hoveredAirport.icao}` : hoveredAirport.icao}
              </span>
            </div>
            <div className="mt-0.5 text-[10px] text-slate-600">
              {hoveredAirport.category} · {hoveredAirport.locality}, {hoveredAirport.borough} ·{' '}
              {hoveredAirport.runways.length} {hoveredAirport.runways.length === 1 ? 'runway' : 'runways'}
            </div>
          </div>
        </MapOverlayMarker>
      )}
    </>
  );
};
