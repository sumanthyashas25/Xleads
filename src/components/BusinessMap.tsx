import React, {useCallback, useEffect, useRef, useState} from 'react';
import L from 'leaflet';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import {BusinessRecord, RadiusKm} from '../types/leads';
import {formatDistance} from '../utils/geo';

interface BusinessMapProps {
  centerLat: number;
  centerLng: number;
  locationName: string;
  radiusKm: RadiusKm;
  businesses: BusinessRecord[];
  onCenterChange?: (lat: number, lng: number) => void;
  onSelectBusiness?: (business: BusinessRecord) => void;
  heightClass?: string;
}

const GOOGLE_MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

function getStatusColor(status: BusinessRecord['websiteStatus']): string {
  switch (status) {
    case 'No Official Website Found':
      return '#E50914'; // Red high-intent lead
    case 'Official Website Found':
      return '#16A34A'; // Green already has site
    case 'Social Media Only':
    case 'Directory Listing Only':
      return '#D97706'; // Amber potential
    default:
      return '#525252'; // Neutral verification pending
  }
}

const GoogleMarkerItem: React.FC<{
  business: BusinessRecord;
  onSelect?: (b: BusinessRecord) => void;
}> = ({business, onSelect}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  if (business.lat === null || business.lng === null) return null;
  const pinColor = getStatusColor(business.websiteStatus);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{lat: business.lat, lng: business.lng}}
        title={business.name}
        onClick={() => setOpen(true)}
      >
        <Pin background={pinColor} borderColor="#0A0A0A" glyphColor="#FFFFFF" />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={240}>
          <div className="p-1 text-neutral-900">
            <p className="text-sm font-semibold">{business.name}</p>
            <p className="text-xs text-neutral-600 mt-0.5">
              {business.categoryNames.join(', ')} · {formatDistance(business.distanceKm)}
            </p>
            <p className="text-xs mt-1 font-medium">{business.websiteStatus}</p>
            {onSelect && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSelect(business);
                }}
                className="mt-2 w-full rounded bg-[#E50914] px-2 py-1 text-xs font-medium text-white"
              >
                Open Profile
              </button>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const BusinessMap: React.FC<BusinessMapProps> = ({
  centerLat,
  centerLng,
  locationName,
  radiusKm,
  businesses,
  onCenterChange,
  onSelectBusiness,
  heightClass = 'h-[420px]',
}) => {
  const [mapEngine, setMapEngine] = useState<'osm' | 'google'>('osm');
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const hasGoogleKey = Boolean(GOOGLE_MAPS_KEY && GOOGLE_MAPS_KEY.trim().length > 8);

  // Initialize Leaflet OpenStreetMap instance
  useEffect(() => {
    if (mapEngine !== 'osm') return;
    if (!mapContainerRef.current) return;

    if (!leafletMapRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [centerLat, centerLng],
        zoom: 14,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const group = L.layerGroup().addTo(map);
      leafletMapRef.current = map;
      layerGroupRef.current = group;

      if (onCenterChange) {
        map.on('click', (e: L.LeafletMouseEvent) => {
          onCenterChange(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
        });
      }
    }

    return () => {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, [mapEngine]);

  // Update center, radius circle, and business markers on Leaflet
  useEffect(() => {
    if (mapEngine !== 'osm') return;
    const map = leafletMapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    map.setView([centerLat, centerLng], radiusKm <= 1 ? 15 : radiusKm <= 1.5 ? 14 : 14);

    // Radius circle (straight-line distance)
    L.circle([centerLat, centerLng], {
      radius: radiusKm * 1000,
      color: '#E50914',
      weight: 2,
      opacity: 0.85,
      fillColor: '#E50914',
      fillOpacity: 0.08,
    }).addTo(group);

    // Search center pin (draggable if callback provided)
    const centerIcon = L.divIcon({
      className: 'xmax-center-pin',
      html: `<div style="width:16px;height:16px;border-radius:9999px;background:#E50914;border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.6);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });

    const centerMarker = L.marker([centerLat, centerLng], {
      icon: centerIcon,
      draggable: Boolean(onCenterChange),
    }).addTo(group);
    centerMarker.bindTooltip(`${locationName} (${radiusKm} km radius)`, {direction: 'top'});

    if (onCenterChange) {
      centerMarker.on('dragend', () => {
        const pos = centerMarker.getLatLng();
        onCenterChange(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      });
    }

    // Plot businesses
    const plotted = businesses.filter((b) => b.lat !== null && b.lng !== null).slice(0, 400);
    for (const biz of plotted) {
      const color = getStatusColor(biz.websiteStatus);
      const marker = L.circleMarker([biz.lat as number, biz.lng as number], {
        radius: 7,
        fillColor: color,
        color: '#FFFFFF',
        weight: 1.5,
        opacity: 1,
        fillOpacity: 0.92,
      }).addTo(group);

      const popupEl = document.createElement('div');
      popupEl.style.minWidth = '180px';

      const titleEl = document.createElement('div');
      titleEl.textContent = biz.name;
      titleEl.style.cssText = 'font-weight:600;font-size:13px;margin-bottom:2px;';
      popupEl.appendChild(titleEl);

      const subEl = document.createElement('div');
      subEl.textContent = `${biz.categoryNames[0] || ''} · ${formatDistance(biz.distanceKm)}`;
      subEl.style.cssText = 'font-size:11px;opacity:0.8;margin-bottom:4px;';
      popupEl.appendChild(subEl);

      const statusEl = document.createElement('div');
      statusEl.textContent = `${biz.websiteStatus} · Score ${biz.leadScore}`;
      statusEl.style.cssText = 'font-size:11px;margin-bottom:6px;';
      popupEl.appendChild(statusEl);

      if (onSelectBusiness) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'View Lead Profile';
        btn.style.cssText =
          'width:100%;background:#E50914;color:#fff;border:none;border-radius:4px;padding:5px 8px;font-size:11px;font-weight:600;cursor:pointer;';
        btn.onclick = () => onSelectBusiness(biz);
        popupEl.appendChild(btn);
      }
      marker.bindPopup(popupEl);
    }
  }, [mapEngine, centerLat, centerLng, locationName, radiusKm, businesses, onCenterChange, onSelectBusiness]);

  const handleMapSwitch = useCallback((mode: 'osm' | 'google') => {
    setMapEngine(mode);
  }, []);

  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-neutral-200 dark:border-neutral-800">
        <div className="flex items-center gap-3 text-xs text-neutral-600 dark:text-neutral-300">
          <span className="font-medium text-[#0A0A0A] dark:text-white">{locationName}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {centerLat.toFixed(4)}, {centerLng.toFixed(4)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{radiusKm} km straight-line radius</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-neutral-200 dark:border-neutral-700 p-0.5 bg-neutral-100 dark:bg-[#0A0A0A]">
            <button
              type="button"
              onClick={() => handleMapSwitch('osm')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                mapEngine === 'osm'
                  ? 'bg-[#E50914] text-white'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              OpenStreetMap (Free)
            </button>
            <button
              type="button"
              onClick={() => handleMapSwitch('google')}
              disabled={!hasGoogleKey}
              title={
                hasGoogleKey
                  ? 'Switch to Google Maps view'
                  : 'Optional: set VITE_GOOGLE_MAPS_API_KEY to enable Google Maps view'
              }
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                mapEngine === 'google'
                  ? 'bg-[#E50914] text-white'
                  : 'text-neutral-600 dark:text-neutral-400 disabled:opacity-40 disabled:cursor-not-allowed'
              }`}
            >
              Google Maps
            </button>
          </div>
        </div>
      </div>

      {mapEngine === 'osm' ? (
        <div ref={mapContainerRef} className={`w-full ${heightClass} z-0`} />
      ) : hasGoogleKey ? (
        <div className={`w-full ${heightClass}`}>
          <APIProvider apiKey={GOOGLE_MAPS_KEY!} libraries={['marker']}>
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={{lat: centerLat, lng: centerLng}}
              center={{lat: centerLat, lng: centerLng}}
              defaultZoom={14}
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{width: '100%', height: '100%'}}
            >
              {businesses.slice(0, 150).map((b) => (
                <GoogleMarkerItem key={b.id} business={b} onSelect={onSelectBusiness} />
              ))}
            </GoogleMap>
          </APIProvider>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-neutral-200 dark:border-neutral-800 text-[11px] text-neutral-500 dark:text-neutral-400">
        <div className="flex flex-wrap items-center gap-4">
          <span>Red pin: No official website</span>
          <span>Amber pin: Social / Directory only</span>
          <span>Green pin: Official website found</span>
          <span>Grey pin: Verification pending</span>
        </div>
        {onCenterChange && <span>Click map or drag center pin to adjust coordinates</span>}
      </div>
    </div>
  );
};
