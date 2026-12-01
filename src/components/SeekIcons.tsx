import React from 'react';

interface IconProps {
  className?: string;
}

export const SeekBack5sIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
    <text
      x="12"
      y="14.6"
      textAnchor="middle"
      fill="currentColor"
      stroke="none"
      fontSize="6.8"
      fontWeight="700"
      fontFamily="var(--font-sans), system-ui, sans-serif"
      letterSpacing="-0.2"
    >
      5s
    </text>
  </svg>
);

export const SeekForward5sIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
    <path d="M21 3v5h-5" />
    <text
      x="12"
      y="14.6"
      textAnchor="middle"
      fill="currentColor"
      stroke="none"
      fontSize="6.8"
      fontWeight="700"
      fontFamily="var(--font-sans), system-ui, sans-serif"
      letterSpacing="-0.2"
    >
      5s
    </text>
  </svg>
);
