import React from 'react';
/** Flat illustration of a hospital building. Original artwork, no claims. */
export const HospitalArt: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 520 360" className={className} role="img" aria-label="Illustration of a hospital building">
    <rect width="520" height="360" rx="24" fill="#EAF1FD" />
    <circle cx="430" cy="80" r="34" fill="#FFFFFF" opacity=".9" />
    <ellipse cx="110" cy="70" rx="46" ry="14" fill="#fff" opacity=".9" /><ellipse cx="140" cy="62" rx="30" ry="12" fill="#fff" opacity=".9" />
    <rect x="0" y="292" width="520" height="68" fill="#C9DBFA" />
    <rect x="0" y="300" width="520" height="60" fill="#B6CDF5" />
    <rect x="130" y="110" width="260" height="186" rx="6" fill="#FFFFFF" />
    <rect x="130" y="110" width="260" height="26" rx="6" fill="#1769E8" />
    <rect x="70" y="170" width="70" height="126" rx="4" fill="#DCE8FC" /><rect x="380" y="170" width="70" height="126" rx="4" fill="#DCE8FC" />
    {[0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => <rect key={`${r}${c}`} x={148 + c * 46} y={150 + r * 40} width="30" height="26" rx="3" fill="#C9DBFA" />))}
    {[0, 1].map((r) => <g key={r}><rect x={84} y={186 + r * 44} width="16" height="22" rx="2" fill="#fff" /><rect x={110} y={186 + r * 44} width="16" height="22" rx="2" fill="#fff" /><rect x={394} y={186 + r * 44} width="16" height="22" rx="2" fill="#fff" /><rect x={420} y={186 + r * 44} width="16" height="22" rx="2" fill="#fff" /></g>)}
    <rect x="228" y="236" width="64" height="60" rx="4" fill="#1769E8" /><rect x="236" y="244" width="22" height="52" fill="#9CC3FA" /><rect x="262" y="244" width="22" height="52" fill="#9CC3FA" />
    <circle cx="260" cy="76" r="30" fill="#1769E8" /><rect x="254" y="58" width="12" height="36" rx="2" fill="#fff" /><rect x="242" y="70" width="36" height="12" rx="2" fill="#fff" />
    <rect x="258" y="94" width="4" height="16" fill="#1769E8" />
    <g fill="#5B9BF0"><circle cx="36" cy="276" r="22" /><rect x="33" y="290" width="6" height="18" fill="#3A6FBF" /><circle cx="486" cy="276" r="22" /><rect x="483" y="290" width="6" height="18" fill="#3A6FBF" /></g>
  </svg>
);
