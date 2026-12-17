import React from 'react';

interface TraceMarkProps {
  className?: string;
}

/**
 * Custom geometric optical calibration reticle emblem for TRACE.
 * Represents a forensic colorimetric viewfinder aperture with corner alignment ticks.
 */
export const TraceMark: React.FC<TraceMarkProps> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Outer optical viewfinder corners */}
    <path
      d="M3 9V4.5C3 3.67 3.67 3 4.5 3H9M19 3H23.5C24.33 3 25 3.67 25 4.5V9M25 19V23.5C25 24.33 24.33 25 23.5 25H19M9 25H4.5C3.67 25 3 24.33 3 23.5V19"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
    />
    {/* Precision central measurement diamond & reticle cross */}
    <path
      d="M14 7.5L20.5 14L14 20.5L7.5 14L14 7.5Z"
      stroke="#20C4D8"
      strokeWidth="1.5"
    />
    <rect x="12.25" y="12.25" width="3.5" height="3.5" fill="#20C4D8" />
  </svg>
);
