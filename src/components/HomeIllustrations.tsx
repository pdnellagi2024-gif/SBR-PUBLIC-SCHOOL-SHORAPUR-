import React from 'react';

export function VisionIllustration({ className = 'w-full h-44' }: { className?: string }) {
  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-gradient-to-br from-blue-950 via-blue-800 to-sky-700 ${className}`}
    >
      <svg
        viewBox="0 0 480 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full object-cover"
        role="img"
        aria-label="Educational vision illustration showing rising sun, open book, and lamp of knowledge"
      >
        <defs>
          <radialGradient id="visionGlow" cx="50%" cy="46%" r="52%">
            <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.88" />
            <stop offset="55%" stopColor="#F59E0B" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="480" height="220" fill="url(#visionGlow)" />
        {/* Rays of enlightenment */}
        <g stroke="#FEF3C7" strokeOpacity="0.24" strokeWidth="1.5">
          <line x1="240" y1="92" x2="240" y2="20" />
          <line x1="240" y1="92" x2="178" y2="34" />
          <line x1="240" y1="92" x2="302" y2="34" />
          <line x1="240" y1="92" x2="132" y2="66" />
          <line x1="240" y1="92" x2="348" y2="66" />
        </g>
        {/* Horizon arcs */}
        <path d="M0 178 Q120 144 240 162 T480 156 L480 220 L0 220 Z" fill="#0F265C" fillOpacity="0.55" />
        <path d="M0 194 Q150 168 290 184 T480 176 L480 220 L0 220 Z" fill="#0B1D47" fillOpacity="0.82" />
        {/* Classical lamp of knowledge */}
        <path d="M240 44 C248 56 250 65 240 73 C230 65 232 56 240 44 Z" fill="#FDE68A" />
        <path d="M240 52 C244 59 245 64 240 69 C235 64 236 59 240 52 Z" fill="#FFFFFF" />
        <path d="M210 82 Q240 94 270 82 L260 98 Q240 105 220 98 Z" fill="#F59E0B" />
        <rect x="234" y="98" width="12" height="12" rx="2" fill="#D97706" />
        {/* Open book foundation */}
        <path d="M150 132 Q195 118 240 132 Q285 118 330 132 L322 176 Q282 162 240 176 Q198 162 158 176 Z" fill="#FFFFFF" />
        <path d="M240 132 V176" stroke="#CBD5E1" strokeWidth="2" />
        <path d="M170 144 Q202 136 228 144" stroke="#93C5FD" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M172 155 Q202 148 228 155" stroke="#BFDBFE" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M252 144 Q278 136 310 144" stroke="#93C5FD" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M252 155 Q278 148 308 155" stroke="#BFDBFE" strokeWidth="2.5" strokeLinecap="round" />
        {/* Stars */}
        <circle cx="96" cy="54" r="2.5" fill="#FEF3C7" fillOpacity="0.7" />
        <circle cx="386" cy="48" r="2.5" fill="#FEF3C7" fillOpacity="0.7" />
        <circle cx="418" cy="96" r="2" fill="#BFDBFE" fillOpacity="0.6" />
        <circle cx="64" cy="108" r="2" fill="#BFDBFE" fillOpacity="0.6" />
      </svg>
    </div>
  );
}

export function MissionIllustration({ className = 'w-full h-44' }: { className?: string }) {
  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-gradient-to-br from-teal-900 via-emerald-800 to-cyan-800 ${className}`}
    >
      <svg
        viewBox="0 0 480 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full object-cover"
        role="img"
        aria-label="Educational mission illustration showing compass, graduation cap, and academic path"
      >
        <circle cx="390" cy="40" r="95" fill="#FFFFFF" fillOpacity="0.06" />
        <circle cx="80" cy="185" r="85" fill="#FDE68A" fillOpacity="0.08" />
        {/* Guiding pathway */}
        <path d="M0 185 Q140 155 240 172 T480 152 L480 220 L0 220 Z" fill="#064E3B" fillOpacity="0.62" />
        {/* Academic compass emblem */}
        <circle cx="240" cy="108" r="56" stroke="#A7F3D0" strokeOpacity="0.45" strokeWidth="2" />
        <circle cx="240" cy="108" r="44" fill="#FFFFFF" fillOpacity="0.1" stroke="#FEF3C7" strokeOpacity="0.55" strokeWidth="1.5" />
        {/* Compass star needle */}
        <polygon points="240,60 250,108 240,118 230,108" fill="#FDE68A" />
        <polygon points="240,156 250,108 240,98 230,108" fill="#E2E8F0" fillOpacity="0.85" />
        <circle cx="240" cy="108" r="6" fill="#065F46" stroke="#FEF3C7" strokeWidth="2" />
        {/* Left stacked textbooks */}
        <rect x="78" y="138" width="66" height="14" rx="3" fill="#FFFFFF" fillOpacity="0.9" />
        <rect x="84" y="122" width="58" height="14" rx="3" fill="#A7F3D0" fillOpacity="0.9" />
        <rect x="92" y="106" width="50" height="14" rx="3" fill="#FDE68A" fillOpacity="0.9" />
        {/* Right graduation mortarboard */}
        <polygon points="364,96 406,112 364,128 322,112" fill="#FFFFFF" fillOpacity="0.95" />
        <path d="M342 122 V140 Q364 150 386 140 V122" fill="#A7F3D0" fillOpacity="0.85" />
        <line x1="406" y1="112" x2="406" y2="142" stroke="#FDE68A" strokeWidth="2.5" />
        <circle cx="406" cy="144" r="4" fill="#F59E0B" />
      </svg>
    </div>
  );
}

export function StudentLoginIllustration({ className = 'w-20 h-20' }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 96" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <rect width="96" height="96" rx="22" fill="#EFF6FF" />
      <circle cx="48" cy="48" r="36" fill="#DBEAFE" fillOpacity="0.7" />
      {/* Graduation cap */}
      <polygon points="48,22 76,34 48,46 20,34" fill="#1D4ED8" />
      <path d="M33 41 V53 C33 58 40 62 48 62 C56 62 63 58 63 53 V41" fill="#1E3A8A" />
      <line x1="72" y1="36" x2="72" y2="55" stroke="#F59E0B" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="72" cy="57" r="3.5" fill="#F59E0B" />
      {/* Open notebook */}
      <path d="M26 68 Q37 63 48 68 Q59 63 70 68 V77 Q59 72 48 77 Q37 72 26 77 Z" fill="#FFFFFF" stroke="#2563EB" strokeWidth="2" />
      <line x1="48" y1="68" x2="48" y2="77" stroke="#93C5FD" strokeWidth="1.5" />
    </svg>
  );
}

export function TeacherLoginIllustration({ className = 'w-20 h-20' }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 96" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <rect width="96" height="96" rx="22" fill="#F0FDFA" />
      <circle cx="48" cy="48" r="36" fill="#CCFBF1" fillOpacity="0.75" />
      {/* Classroom board */}
      <rect x="20" y="24" width="56" height="36" rx="6" fill="#0F766E" />
      <rect x="25" y="29" width="46" height="26" rx="3" fill="#115E59" />
      {/* Board lines */}
      <line x1="31" y1="37" x2="57" y2="37" stroke="#99F6E4" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="31" y1="45" x2="49" y2="45" stroke="#5EEAD4" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="62" cy="44" r="4" fill="#F59E0B" />
      {/* Stand & podium */}
      <line x1="48" y1="60" x2="48" y2="74" stroke="#0F766E" strokeWidth="3" strokeLinecap="round" />
      <line x1="34" y1="74" x2="62" y2="74" stroke="#0F766E" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function AdminLoginIllustration({ className = 'w-20 h-20' }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 96" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <rect width="96" height="96" rx="22" fill="#F8FAFC" />
      <circle cx="48" cy="48" r="36" fill="#E2E8F0" fillOpacity="0.75" />
      {/* Institutional shield */}
      <path
        d="M48 18 L72 28 V49 C72 64 61 74 48 79 C35 74 24 64 24 49 V28 L48 18 Z"
        fill="#0F172A"
      />
      <path
        d="M48 24 L66 32 V49 C66 60 58 68 48 72 C38 68 30 60 30 49 V32 L48 24 Z"
        fill="#1E3A8A"
      />
      {/* Golden institutional emblem star / columns */}
      <rect x="38" y="45" width="4" height="14" rx="1" fill="#FDE68A" />
      <rect x="46" y="45" width="4" height="14" rx="1" fill="#FDE68A" />
      <rect x="54" y="45" width="4" height="14" rx="1" fill="#FDE68A" />
      <polygon points="48,32 61,42 35,42" fill="#F59E0B" />
      <rect x="35" y="59" width="26" height="3.5" rx="1" fill="#F59E0B" />
    </svg>
  );
}

export function HeritageIllustration({ className = 'w-full h-56' }: { className?: string }) {
  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-gradient-to-br from-blue-950 via-indigo-950 to-blue-900 ${className}`}
    >
      <svg
        viewBox="0 0 520 260"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full object-cover"
        role="img"
        aria-label="Heritage institutional architecture representing 1903 educational legacy"
      >
        <circle cx="440" cy="45" r="100" fill="#F59E0B" fillOpacity="0.1" />
        <circle cx="70" cy="220" r="95" fill="#60A5FA" fillOpacity="0.1" />
        {/* Classical heritage pavilion */}
        <polygon points="260,36 126,102 394,102" fill="#1D4ED8" stroke="#93C5FD" strokeOpacity="0.4" strokeWidth="1.5" />
        <polygon points="260,50 156,100 364,100" fill="#1E3A8A" />
        <circle cx="260" cy="78" r="13" fill="#F59E0B" />
        <text x="260" y="82" textAnchor="middle" fill="#0F172A" fontSize="9.5" fontWeight="800">1903</text>
        <rect x="136" y="102" width="248" height="12" fill="#E2E8F0" />
        {[162, 206, 250, 294, 338].map((x) => (
          <g key={x}>
            <rect x={x} y="114" width="16" height="86" fill="#F8FAFC" fillOpacity="0.92" />
            <rect x={x - 3} y="114" width="22" height="6" fill="#CBD5E1" />
            <rect x={x - 3} y="196" width="22" height="6" fill="#CBD5E1" />
          </g>
        ))}
        <rect x="118" y="202" width="284" height="12" rx="2" fill="#CBD5E1" />
        <rect x="98" y="214" width="324" height="14" rx="2" fill="#94A3B8" fillOpacity="0.65" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent px-5 py-3.5 text-white">
        <p className="text-xs font-medium text-amber-200">Sharnbasveshwar Vidya Vardhak Sangha</p>
        <p className="text-sm font-semibold">Over a Century of Value-Based Education Since 1903</p>
      </div>
    </div>
  );
}

export function FacilitiesIllustration({ className = 'w-full h-52' }: { className?: string }) {
  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-gradient-to-br from-sky-900 via-blue-900 to-slate-900 ${className}`}
    >
      <svg
        viewBox="0 0 520 240"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full object-cover"
        role="img"
        aria-label="School campus facilities including science laboratory, computer lab, and library"
      >
        {/* Science lab flask */}
        <g transform="translate(55, 42)">
          <rect width="120" height="145" rx="14" fill="#FFFFFF" fillOpacity="0.09" stroke="#93C5FD" strokeOpacity="0.25" />
          <path d="M50 32 H70 V58 L92 104 A10 10 0 0 1 83 118 H37 A10 10 0 0 1 28 104 L50 58 Z" stroke="#BAE6FD" strokeWidth="3" fill="#0284C7" fillOpacity="0.25" />
          <path d="M36 92 H84 L90 105 A7 7 0 0 1 83 115 H37 A7 7 0 0 1 30 105 Z" fill="#38BDF8" fillOpacity="0.75" />
          <circle cx="56" cy="82" r="3.5" fill="#E0F2FE" />
          <circle cx="67" cy="70" r="2.5" fill="#E0F2FE" />
        </g>
        {/* Smart Classroom / Computer Lab */}
        <g transform="translate(200, 34)">
          <rect width="128" height="156" rx="14" fill="#FFFFFF" fillOpacity="0.12" stroke="#93C5FD" strokeOpacity="0.3" />
          <rect x="22" y="34" width="84" height="58" rx="6" fill="#0F172A" stroke="#60A5FA" strokeWidth="2.5" />
          <line x1="34" y1="52" x2="76" y2="52" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
          <line x1="34" y1="64" x2="90" y2="64" stroke="#93C5FD" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="34" y1="76" x2="66" y2="76" stroke="#FDE68A" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="54" y="92" width="20" height="12" fill="#94A3B8" />
          <rect x="40" y="104" width="48" height="6" rx="3" fill="#CBD5E1" />
        </g>
        {/* Library Bookshelf */}
        <g transform="translate(352, 42)">
          <rect width="120" height="145" rx="14" fill="#FFFFFF" fillOpacity="0.09" stroke="#93C5FD" strokeOpacity="0.25" />
          <rect x="24" y="42" width="14" height="64" rx="2" fill="#F59E0B" />
          <rect x="42" y="34" width="16" height="72" rx="2" fill="#60A5FA" />
          <rect x="62" y="46" width="14" height="60" rx="2" fill="#34D399" />
          <rect x="80" y="38" width="15" height="68" rx="2" fill="#F8FAFC" fillOpacity="0.9" />
          <rect x="18" y="106" width="84" height="8" rx="2" fill="#CBD5E1" />
        </g>
      </svg>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent px-5 py-3 text-white">
        <p className="text-xs font-medium text-sky-200">Modern Residential & Academic Campus</p>
        <p className="text-sm font-semibold">Science Labs · Computer Lab · Library · Safe Campus</p>
      </div>
    </div>
  );
}

export function ActivitiesIllustration({ className = 'w-full h-52' }: { className?: string }) {
  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-gradient-to-br from-emerald-900 via-teal-800 to-blue-900 ${className}`}
    >
      <svg
        viewBox="0 0 520 240"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full object-cover"
        role="img"
        aria-label="Co-curricular sports, arts, music, and student activities illustration"
      >
        {/* Athletics track curves */}
        <path d="M0 175 Q260 120 520 175" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="3" />
        <path d="M0 198 Q260 143 520 198" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="3" />
        {/* Trophy */}
        <g transform="translate(88, 52)">
          <path d="M22 14 H78 V46 C78 64 65 78 50 78 C35 78 22 64 22 46 V14 Z" fill="#FBBF24" />
          <path d="M22 24 H10 C10 42 16 50 22 50" stroke="#FDE68A" strokeWidth="4" />
          <path d="M78 24 H90 C90 42 84 50 78 50" stroke="#FDE68A" strokeWidth="4" />
          <rect x="44" y="78" width="12" height="22" fill="#D97706" />
          <rect x="28" y="100" width="44" height="10" rx="3" fill="#FEF3C7" />
        </g>
        {/* Cultural Stage / Music Note */}
        <g transform="translate(222, 48)">
          <circle cx="48" cy="54" r="46" fill="#FFFFFF" fillOpacity="0.1" stroke="#A7F3D0" strokeOpacity="0.35" strokeWidth="1.5" />
          <path d="M40 72 V34 L68 28 V64" stroke="#FDE68A" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="34" cy="72" r="8" fill="#FDE68A" />
          <circle cx="62" cy="64" r="8" fill="#FDE68A" />
        </g>
        {/* Arts & Science Palette */}
        <g transform="translate(362, 56)">
          <circle cx="44" cy="48" r="40" fill="#FFFFFF" fillOpacity="0.14" stroke="#93C5FD" strokeOpacity="0.35" strokeWidth="1.5" />
          <circle cx="30" cy="36" r="7" fill="#F97316" />
          <circle cx="52" cy="30" r="7" fill="#38BDF8" />
          <circle cx="64" cy="48" r="7" fill="#34D399" />
          <circle cx="48" cy="66" r="7" fill="#FBBF24" />
          <circle cx="28" cy="58" r="6" fill="#0F172A" fillOpacity="0.45" />
        </g>
      </svg>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent px-5 py-3 text-white">
        <p className="text-xs font-medium text-emerald-200">Beyond the Classroom</p>
        <p className="text-sm font-semibold">Sports · Cultural Programmes · Yoga · Science Exhibitions</p>
      </div>
    </div>
  );
}
