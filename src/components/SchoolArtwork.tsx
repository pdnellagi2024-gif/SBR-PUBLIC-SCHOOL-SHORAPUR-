import React, { useState } from 'react';

export const OFFICIAL_SCHOOL_LOGO_URL = '/assets/aistudio/sharana1_f13a014e.jpg';
export const OFFICIAL_SCHOOL_HEADER_URL =
  '/assets/aistudio/Screenshot_2026-10-30-19-18-32-18_e2d5b3f32b79de1d45acd1fad96fbb0f_ef117906.jpg';

export function SchoolEmblem({
  className = 'w-10 h-10',
  logoUrl,
}: {
  className?: string;
  logoUrl?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = logoUrl && logoUrl.trim() ? logoUrl : OFFICIAL_SCHOOL_LOGO_URL;

  if (imgFailed) {
    return (
      <div
        className={`rounded-full bg-blue-900 text-amber-300 font-bold flex items-center justify-center ring-2 ring-amber-400/70 select-none ${className}`}
        aria-label="SBR Public School Logo"
      >
        SBR
      </div>
    );
  }

  return (
    <div
      className={`rounded-full overflow-hidden aspect-square bg-white ring-2 ring-amber-400/80 shadow-xs shrink-0 ${className}`}
    >
      <img
        src={src}
        alt="SBR Public School Official Logo"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover object-top block"
      />
    </div>
  );
}

export function OfficialSchoolHeader({
  className = '',
  posterUrl,
}: {
  className?: string;
  posterUrl?: string;
}) {
  const src = posterUrl && posterUrl.trim() ? posterUrl : OFFICIAL_SCHOOL_HEADER_URL;
  return (
    <div className={`w-full bg-white ${className}`}>
      <img
        src={src}
        alt="Centenary Celebrated Sharnbasveshwar Vidya Vardhak Sangha, Kalaburagi — Sharnbasva Residential Public School, Hasanapur, Shorapur, Tq: Shorapur, Dist: Yadgir"
        className="w-full h-auto block object-contain mx-auto"
      />
    </div>
  );
}

export const OFFICIAL_SCHOOL_CAMPUS_PHOTO_URL =
  '/assets/aistudio/file_00000000a6b4820b8e6d6321d7ec7eb9_003084eb.png';

export function CampusHeroArtwork() {
  const [photoFailed, setPhotoFailed] = useState(false);

  return (
    <div className="relative w-full h-full min-h-[280px] lg:min-h-[380px] rounded-xl overflow-hidden bg-gradient-to-br from-blue-950 via-blue-900 to-blue-800 border border-blue-800/30 shadow-sm">
      {!photoFailed ? (
        <img
          src={OFFICIAL_SCHOOL_CAMPUS_PHOTO_URL}
          alt="Sharnbasva Residential Public School, Shorapur Campus Building"
          referrerPolicy="no-referrer"
          onError={() => setPhotoFailed(true)}
          className="w-full h-full object-cover object-center block"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center p-6 text-center text-blue-100">
          <div>
            <p className="text-base font-bold">Sharnbasva Residential Public School</p>
            <p className="text-xs text-blue-200 mt-1">Hasnapur, Shorapur, Karnataka</p>
          </div>
        </div>
      )}

      {/* Bottom editorial caption overlay with measured scrim */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent px-5 py-4 text-white">
        <p className="text-xs font-medium text-blue-200">
          Hasnapur, Shorapur · Dist. Yadgir, Karnataka
        </p>
        <p className="text-sm font-semibold tracking-tight">
          Sharnbasva Residential Public School Campus
        </p>
      </div>
    </div>
  );
}

const SCENE_CONFIG: Record<
  string,
  { from: string; to: string; accent: string; subtitle: string; motif: string }
> = {
  'scene:annual-day': {
    from: '#1E3A8A',
    to: '#312E81',
    accent: '#F59E0B',
    subtitle: 'Auditorium Cultural Stage',
    motif: 'stage',
  },
  'scene:independence-day': {
    from: '#0F265C',
    to: '#1D4ED8',
    accent: '#F97316',
    subtitle: '15 August Flag Hoisting',
    motif: 'flag',
  },
  'scene:republic-day': {
    from: '#1E3A8A',
    to: '#0369A1',
    accent: '#22C55E',
    subtitle: '26 January Ceremonial Parade',
    motif: 'flag',
  },
  'scene:sports': {
    from: '#1E40AF',
    to: '#0F766E',
    accent: '#FBBF24',
    subtitle: 'Campus Athletics Ground',
    motif: 'sports',
  },
  'scene:classroom': {
    from: '#172554',
    to: '#1E40AF',
    accent: '#38BDF8',
    subtitle: 'Composite Science Laboratory',
    motif: 'lab',
  },
  'scene:trip': {
    from: '#1E3A8A',
    to: '#475569',
    accent: '#F59E0B',
    subtitle: 'Karnataka Heritage Excursion',
    motif: 'trip',
  },
  'scene:cultural': {
    from: '#1E3A8A',
    to: '#7C2D12',
    accent: '#FBBF24',
    subtitle: 'Karnataka Rajyotsava Celebration',
    motif: 'stage',
  },
  'scene:function': {
    from: '#0F172A',
    to: '#1E3A8A',
    accent: '#60A5FA',
    subtitle: 'Student Council Investiture',
    motif: 'ceremony',
  },
};

export function GalleryImage({
  imageUrl,
  title,
  category,
  className = 'w-full aspect-[4/3]',
}: {
  imageUrl: string;
  title: string;
  category: string;
  className?: string;
}) {
  const [imgError, setImgError] = useState(false);
  const isUploadedPhoto =
    !imageUrl.startsWith('scene:') && !imgError && (imageUrl.startsWith('/api/files/gallery/') || imageUrl.startsWith('http'));

  if (isUploadedPhoto) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 ${className}`}>
        <img
          src={imageUrl}
          alt={title}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  const cfg = SCENE_CONFIG[imageUrl] || SCENE_CONFIG['scene:function'];

  return (
    <div
      className={`relative overflow-hidden select-none ${className}`}
      style={{
        background: `linear-gradient(135deg, ${cfg.from} 0%, ${cfg.to} 100%)`,
      }}
    >
      <svg
        viewBox="0 0 400 300"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
        role="img"
        aria-label={title}
      >
        {/* Subtle geometric architectural grid */}
        <circle cx="340" cy="40" r="110" fill="#FFFFFF" fillOpacity="0.06" />
        <circle cx="50" cy="260" r="95" fill={cfg.accent} fillOpacity="0.12" />

        {cfg.motif === 'flag' && (
          <g>
            <rect x="112" y="54" width="6" height="190" fill="#E2E8F0" />
            <rect x="118" y="60" width="120" height="24" fill="#F97316" />
            <rect x="118" y="84" width="120" height="24" fill="#FFFFFF" />
            <circle cx="178" cy="96" r="9" stroke="#1E3A8A" strokeWidth="2" />
            <rect x="118" y="108" width="120" height="24" fill="#16A34A" />
            <rect x="92" y="236" width="46" height="14" rx="2" fill="#FFFFFF" fillOpacity="0.9" />
            {/* Parade lines */}
            <rect x="170" y="205" width="175" height="6" rx="3" fill="#FFFFFF" fillOpacity="0.25" />
            <rect x="190" y="222" width="145" height="6" rx="3" fill="#FFFFFF" fillOpacity="0.18" />
          </g>
        )}

        {cfg.motif === 'stage' && (
          <g>
            {/* Stage curtains */}
            <path d="M0 0 H110 Q75 110 40 220 H0 Z" fill="#0F172A" fillOpacity="0.35" />
            <path d="M400 0 H290 Q325 110 360 220 H400 Z" fill="#0F172A" fillOpacity="0.35" />
            {/* Spotlights */}
            <polygon points="140,0 70,230 210,230" fill="#FDE68A" fillOpacity="0.14" />
            <polygon points="260,0 190,230 330,230" fill="#FDE68A" fillOpacity="0.14" />
            {/* Stage floor */}
            <rect x="35" y="220" width="330" height="18" rx="4" fill={cfg.accent} fillOpacity="0.85" />
            {/* Stylized cultural lamp */}
            <path d="M200 120 L214 148 H186 Z" fill="#FDE68A" />
            <rect x="196" y="148" width="8" height="58" fill="#F59E0B" />
            <rect x="176" y="206" width="48" height="14" rx="3" fill="#F59E0B" />
          </g>
        )}

        {cfg.motif === 'sports' && (
          <g>
            {/* Track lanes */}
            <path d="M0 205 Q200 165 400 205" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="3" />
            <path d="M0 230 Q200 190 400 230" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="3" />
            <path d="M0 255 Q200 215 400 255" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="3" />
            {/* Trophy silhouette */}
            <path d="M168 78 H232 V112 C232 132 218 148 200 148 C182 148 168 132 168 112 V78 Z" fill="#FBBF24" />
            <rect x="194" y="148" width="12" height="24" fill="#F59E0B" />
            <rect x="174" y="172" width="52" height="10" rx="2" fill="#FDE68A" />
          </g>
        )}

        {cfg.motif === 'lab' && (
          <g>
            {/* Flask */}
            <path d="M184 74 H216 V112 L252 184 A14 14 0 0 1 240 204 H160 A14 14 0 0 1 148 184 L184 112 Z" stroke="#E0F2FE" strokeWidth="4" fill="#FFFFFF" fillOpacity="0.1" />
            <path d="M164 162 H236 L246 184 A10 10 0 0 1 238 198 H162 A10 10 0 0 1 154 184 Z" fill="#38BDF8" fillOpacity="0.7" />
            <circle cx="190" cy="145" r="5" fill="#BAE6FD" />
            <circle cx="208" cy="130" r="4" fill="#BAE6FD" />
            <circle cx="200" cy="176" r="6" fill="#E0F2FE" />
          </g>
        )}

        {cfg.motif === 'trip' && (
          <g>
            {/* Heritage temple / stone pavilion silhouette */}
            <polygon points="200,66 140,126 260,126" fill="#F59E0B" fillOpacity="0.85" />
            <rect x="148" y="126" width="104" height="14" fill="#FDE68A" />
            {[160, 186, 212, 238].map((x) => (
              <rect key={x} x={x - 5} y="140" width="10" height="72" fill="#FFFFFF" fillOpacity="0.85" />
            ))}
            <rect x="132" y="212" width="136" height="16" rx="2" fill="#E2E8F0" />
          </g>
        )}

        {cfg.motif === 'ceremony' && (
          <g>
            <path
              d="M200 66 L256 88 V138 C256 175 232 202 200 214 C168 202 144 175 144 138 V88 L200 66 Z"
              fill="#FFFFFF"
              fillOpacity="0.14"
              stroke="#93C5FD"
              strokeWidth="3"
            />
            <polygon points="200,98 209,122 234,122 214,137 221,161 200,147 179,161 186,137 166,122 191,122" fill="#FBBF24" />
          </g>
        )}
      </svg>

      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent px-4 py-3 text-white">
        <p className="text-[11px] font-medium text-blue-200">{category} · {cfg.subtitle}</p>
      </div>
    </div>
  );
}
