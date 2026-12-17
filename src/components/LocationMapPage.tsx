
import React, { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  useMap,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

import { MapPin, Navigation, ArrowUpRight } from 'lucide-react';
import type { FieldTest } from '../types/trace';
import { ResultLabel } from './DashboardPage';

interface LocationMapPageProps {
  tests: FieldTest[];
  onSelectTest: (testId: string) => void;
}

const DEFAULT_CENTER: [number, number] = [28.585, 77.2];

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pinColorsForCategory(category?: string) {
  if (category === 'POSITIVE') {
    return { bg: '#E11D48', border: '#881337' };
  }

  if (category === 'NEGATIVE') {
    return { bg: '#10B981', border: '#064E3B' };
  }

  if (category === 'INCONCLUSIVE') {
    return { bg: '#D97706', border: '#78350F' };
  }

  return { bg: '#20C4D8', border: '#0E7490' };
}

function createMarkerIcon(category?: string) {
  const colors = pinColorsForCategory(category);

  return L.divIcon({
    className: 'trace-map-marker',
    html: `
      <div style="
        width: 20px;
        height: 20px;
        background: ${colors.bg};
        border: 3px solid ${colors.border};
        border-radius: 50%;
        box-shadow: 0 2px 8px rgba(0,0,0,0.55);
      "></div>
    `,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

const deviceIcon = L.divIcon({
  className: 'trace-map-marker',
  html: `
    <div style="
      width: 18px;
      height: 18px;
      background: #20C4D8;
      border: 3px solid #FFFFFF;
      border-radius: 50%;
      box-shadow: 0 0 0 5px rgba(32,196,216,0.25);
    "></div>
  `,
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

// Re-centres the map when the device GPS position changes.
const MapRecenter: React.FC<{ center: [number, number] }> = ({ center }) => {
  const map = useMap();

  useEffect(() => {
    map.setView(center, map.getZoom());
  }, [center, map]);

  return null;
};

export const LocationMapPage: React.FC<LocationMapPageProps> = ({
  tests,
  onSelectTest,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [userPos, setUserPos] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
  } | null>(null);

  const [gpsMsg, setGpsMsg] = useState('');

  const geotaggedTests = useMemo(
    () =>
      tests.filter(
        (t) =>
          t.gpsLatitude !== null &&
          t.gpsLongitude !== null &&
          Number.isFinite(t.gpsLatitude) &&
          Number.isFinite(t.gpsLongitude)
      ),
    [tests]
  );

  const selectedTest = useMemo(
    () => geotaggedTests.find((t) => t.testId === selectedId) || null,
    [geotaggedTests, selectedId]
  );

  const initialCenter = useMemo<[number, number]>(() => {
    if (userPos) {
      return [userPos.lat, userPos.lng];
    }

    if (geotaggedTests.length > 0) {
      return [
        geotaggedTests[0].gpsLatitude!,
        geotaggedTests[0].gpsLongitude!,
      ];
    }

    return DEFAULT_CENTER;
  }, [userPos, geotaggedTests]);

  const sortedByProximity = useMemo(() => {
    if (!userPos) return geotaggedTests;

    return [...geotaggedTests].sort(
      (a, b) =>
        haversineKm(
          userPos.lat,
          userPos.lng,
          a.gpsLatitude!,
          a.gpsLongitude!
        ) -
        haversineKm(
          userPos.lat,
          userPos.lng,
          b.gpsLatitude!,
          b.gpsLongitude!
        )
    );
  }, [geotaggedTests, userPos]);

  const locateCurrentDevice = () => {
    if (!navigator.geolocation) {
      setGpsMsg('Browser geolocation is unavailable on this device.');
      return;
    }

    setGpsMsg('Acquiring current GPS position...');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserPos({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Number(pos.coords.accuracy.toFixed(1)),
        });

        setGpsMsg(
          `Live GPS fix acquired (±${pos.coords.accuracy.toFixed(1)} m)`
        );
      },
      () => {
        setGpsMsg(
          'Location permission denied. Displaying stored incident markers.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Geospatial Evidence Map
          </h1>

          <p className="text-xs text-slate-400 mt-1">
            Role-authorized field test sites distinguishing device-reported GPS
            fixes from manual location fallbacks.
          </p>
        </div>

        <button
          type="button"
          onClick={locateCurrentDevice}
          className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded border border-white/[0.14] hover:border-[#20C4D8] text-slate-100 hover:text-white font-medium text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Navigation className="w-3.5 h-3.5 text-[#20C4D8]" />
          <span>Locate device GPS</span>
        </button>
      </div>

      {gpsMsg && (
        <div className="text-xs font-mono text-[#20C4D8] border-b border-white/[0.08] pb-3">
          {gpsMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* OpenStreetMap viewport */}
        <div className="lg:col-span-8 border border-white/[0.1] rounded overflow-hidden bg-[#090E18]">
          <div className="w-full h-[500px]">
            <MapContainer
              center={initialCenter}
              zoom={11}
              scrollWheelZoom={true}
              className="w-full h-full"
              style={{ background: '#090E18' }}
            >
              <MapRecenter center={initialCenter} />

              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              {geotaggedTests.map((t) => (
                <Marker
                  key={t.testId}
                  position={[t.gpsLatitude!, t.gpsLongitude!]}
                  icon={createMarkerIcon(t.classification?.category)}
                  eventHandlers={{
                    click: () => setSelectedId(t.testId),
                  }}
                >
                  {selectedId === t.testId && (
                    <Popup
                      eventHandlers={{
                        remove: () => setSelectedId(null),
                      }}
                    >
                      <div className="min-w-[190px] space-y-2 text-slate-900">
                        <div className="font-mono font-bold text-xs">
                          {t.testId}
                        </div>

                        <div className="text-xs font-medium">
                          {t.locationLabel}
                        </div>

                        <div className="text-[11px] text-slate-600 font-mono">
                          {t.gpsLatitude?.toFixed(5)},{' '}
                          {t.gpsLongitude?.toFixed(5)}
                          {t.gpsAccuracyMeters
                            ? ` (±${t.gpsAccuracyMeters}m)`
                            : ''}
                        </div>

                        <div className="text-[11px] text-slate-700">
                          Source:{' '}
                          <strong>
                            {t.locationSource === 'GPS'
                              ? 'Device GPS (Not independently authenticated)'
                              : 'Manual Fallback (Unverified)'}
                          </strong>
                        </div>

                        <div className="text-[11px] text-slate-700">
                          Result:{' '}
                          <strong>
                            {t.classification?.category || 'PENDING'}
                          </strong>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectTest(t.testId)}
                          className="mt-1 px-2.5 py-1 rounded bg-[#090E18] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Open Dossier
                        </button>
                      </div>
                    </Popup>
                  )}
                </Marker>
              ))}

              {userPos && (
                <Marker
                  position={[userPos.lat, userPos.lng]}
                  icon={deviceIcon}
                >
                  <Popup>
                    <div className="text-xs text-slate-900">
                      <strong>Current Officer Device GPS</strong>
                      <div>
                        {userPos.lat}, {userPos.lng}
                      </div>
                      <div>Accuracy: ±{userPos.accuracy} m</div>
                    </div>
                  </Popup>
                </Marker>
              )}
            </MapContainer>
          </div>

          <div className="flex flex-wrap gap-4 px-4 py-3 border-t border-white/[0.08] text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
              Positive
            </span>

            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              Negative
            </span>

            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-600" />
              Inconclusive
            </span>

            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
              Pending / Device
            </span>
          </div>
        </div>

        {/* Right Rail: Authorized Field Sites */}
        <aside className="lg:col-span-4 lg:border-l lg:border-white/[0.08] lg:pl-7 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Authorized Field Sites
            </h2>

            <p className="text-xs text-slate-400 mt-0.5">
              {userPos
                ? 'Ordered by distance to live GPS fix'
                : 'Geotagged records within role scope'}
            </p>
          </div>

          <div className="divide-y divide-white/[0.07] max-h-[410px] overflow-y-auto">
            {sortedByProximity.map((t) => {
              const dist = userPos
                ? haversineKm(
                    userPos.lat,
                    userPos.lng,
                    t.gpsLatitude!,
                    t.gpsLongitude!
                  )
                : null;

              return (
                <div
                  key={t.testId}
                  onClick={() => setSelectedId(t.testId)}
                  className={`py-3.5 px-2 space-y-1.5 cursor-pointer transition-colors ${
                    selectedId === t.testId
                      ? 'bg-white/[0.05]'
                      : 'hover:bg-white/[0.025]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-xs font-medium text-white">
                      {t.testId}
                    </span>

                    <ResultLabel
                      category={t.classification?.category || 'PENDING'}
                    />
                  </div>

                  <div className="text-xs text-slate-300">
                    {t.locationLabel}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
                    <span>
                      {t.gpsLatitude?.toFixed(4)},{' '}
                      {t.gpsLongitude?.toFixed(4)}
                    </span>

                    {t.gpsAccuracyMeters && (
                      <span>±{t.gpsAccuracyMeters}m</span>
                    )}

                    {dist !== null && (
                      <span className="text-[#20C4D8]">
                        {dist.toFixed(1)} km
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-0.5">
                    <span
                      className={
                        t.locationSource === 'GPS'
                          ? 'text-slate-500'
                          : 'text-amber-400/90'
                      }
                    >
                      {t.locationSource === 'GPS'
                        ? 'Device GPS metadata'
                        : 'Manual fallback'}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTest(t.testId);
                      }}
                      className="inline-flex items-center gap-0.5 text-slate-300 hover:text-[#20C4D8] cursor-pointer"
                    >
                      <span>Inspect</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}

            {sortedByProximity.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-500">
                No geotagged tests available.
              </div>
            )}
          </div>

          <p className="pt-3 border-t border-white/[0.08] text-[11px] text-slate-500 leading-relaxed">
            GPS coordinates reflect device-reported metadata and are not
            independently authenticated against spoofing.
          </p>
        </aside>
      </div>
    </div>
  );
};
