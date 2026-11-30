import React, {useEffect, useState} from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Circle,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import {MapPin} from 'lucide-react';
import {
  getCachedGoogleMapsClientKey,
  resolveGoogleMapsClientKey,
} from '../services/googlePlacesDiscovery';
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
                className="mt-2 w-full rounded bg-[#E50914] px-2 py-1 text-xs font-medium text-white cursor-pointer"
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
  const [apiKey, setApiKey] = useState<string>(() => getCachedGoogleMapsClientKey());
  const [loadingKey, setLoadingKey] = useState<boolean>(() => !getCachedGoogleMapsClientKey());

  useEffect(() => {
    if (apiKey && apiKey.length > 8) {
      setLoadingKey(false);
      return;
    }
    let mounted = true;
    resolveGoogleMapsClientKey().then((resolved) => {
      if (mounted) {
        if (resolved) setApiKey(resolved);
        setLoadingKey(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, [apiKey]);

  const hasGoogleKey = Boolean(apiKey && apiKey.trim().length > 8);
  const centerPos = {lat: centerLat, lng: centerLng};
  const plottedBusinesses = businesses.filter((b) => b.lat !== null && b.lng !== null).slice(0, 200);
  const defaultZoom = radiusKm <= 1 ? 15 : radiusKm <= 2 ? 14 : 13;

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

        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
          <MapPin className="h-3.5 w-3.5 text-[#E50914]" />
          Google Maps
        </span>
      </div>

      <div className={`w-full ${heightClass}`}>
        {hasGoogleKey ? (
          <APIProvider apiKey={apiKey} libraries={['maps', 'marker', 'places']} language="en" region="IN">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={centerPos}
              center={centerPos}
              defaultZoom={defaultZoom}
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              onClick={(e) => {
                if (onCenterChange && e.detail.latLng) {
                  onCenterChange(
                    Number(e.detail.latLng.lat.toFixed(6)),
                    Number(e.detail.latLng.lng.toFixed(6))
                  );
                }
              }}
              style={{width: '100%', height: '100%'}}
            >
              <Circle
                center={centerPos}
                radius={radiusKm * 1000}
                strokeColor="#E50914"
                strokeOpacity={0.85}
                strokeWeight={2}
                fillColor="#E50914"
                fillOpacity={0.08}
                clickable={false}
              />

              <AdvancedMarker
                position={centerPos}
                title={`${locationName} (${radiusKm} km radius)`}
                draggable={Boolean(onCenterChange)}
                onDragEnd={(e) => {
                  if (onCenterChange && e.latLng) {
                    onCenterChange(
                      Number(e.latLng.lat().toFixed(6)),
                      Number(e.latLng.lng().toFixed(6))
                    );
                  }
                }}
              >
                <Pin background="#E50914" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
              </AdvancedMarker>

              {plottedBusinesses.map((b) => (
                <GoogleMarkerItem key={b.id} business={b} onSelect={onSelectBusiness} />
              ))}
            </GoogleMap>
          </APIProvider>
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center bg-neutral-100 dark:bg-[#0A0A0A] text-xs text-neutral-500 dark:text-neutral-400">
            <MapPin className="h-6 w-6 text-[#E50914] mb-2" />
            <p className="font-semibold text-[#0A0A0A] dark:text-white">
              {loadingKey ? 'Initializing Google Maps...' : 'Google Maps API Key Required'}
            </p>
            {!loadingKey && (
              <p className="mt-1 max-w-sm">
                Configure VITE_GOOGLE_MAPS_API_KEY in your environment to render interactive Google Maps pins and radius previews.
              </p>
            )}
          </div>
        )}
      </div>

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
