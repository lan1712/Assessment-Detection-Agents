const icons = {
  mail: <><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m3 6 8 6a1.7 1.7 0 0 0 2 0l8-6"/></>,
  camera: <><path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/></>,
  close: <><path d="M6 6l12 12M6 18 18 6"/></>,
  next: <><path d="m9 6 6 6-6 6"/></>,
  down: <><path d="m6 9 6 6 6-6"/></>,
  edit: <><path d="m15.5 5.5 3 3M4 20l4.1-.9L20 7.2a2.2 2.2 0 0 0 0-3.1l-.1-.1a2.2 2.2 0 0 0-3.1 0L4.9 15.9z"/></>,
  cap: <><path d="m2 9 10-5 10 5-10 5zM6 11.3v5q6 4.6 12 0v-5M22 9v7"/></>,
  lect: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 21l3-4m7 4-3-4M7 9h10M7 12h5"/></>,
  at: <><circle cx="12" cy="12" r="4"/><path d="M16 8v5.8c0 4 6 2.6 6-1.8a10 10 0 1 0-4.6 8.4"/></>,
  id: <><rect x="2" y="5" width="20" height="14" rx="2.5"/><circle cx="8" cy="11" r="2"/><path d="M5.3 15.5q2.7-3.5 5.4 0M14 10h4M14 14h3"/></>,
  copy: <><rect x="8" y="8" width="13" height="13" rx="2.2"/><path d="M4 16a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 1"/></>,
  copied: <><path d="m4 12 5 5L20 6"/></>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v1.5"/></>,
  globe: <><circle cx="12" cy="12" r="9.6"/><ellipse cx="12" cy="12" rx="4" ry="9.6"/><path d="M2.4 12h19.2"/></>,
  clock: <><circle cx="12" cy="12" r="9.6"/><path d="M12 6.7V12l3.6 2.1"/></>,
  logout: <><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4m6-13 5 5-5 5m5-5H9"/></>,
}

export function Icon({ name, size = 18 }: { name: keyof typeof icons; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

export function CoverArt() {
  return <svg aria-hidden="true" viewBox="0 0 682 119" preserveAspectRatio="none" fill="none">
    <defs>
      <linearGradient id="profile-surf" x1="0" x2="1" y1=".3" y2=".7">
        <stop stopColor="#8fb5ff" stopOpacity=".4"/>
        <stop offset=".51" stopColor="#8280fa" stopOpacity=".4"/>
        <stop offset="1" stopColor="#efa3ad" stopOpacity=".24"/>
      </linearGradient>
      <linearGradient id="profile-fine">
        <stop stopColor="white" stopOpacity="0"/>
        <stop offset=".27" stopColor="white" stopOpacity=".5"/>
        <stop offset=".72" stopColor="white" stopOpacity=".8"/>
        <stop offset="1" stopColor="white" stopOpacity=".26"/>
      </linearGradient>
    </defs>
    <path fill="url(#profile-surf)" d="M0 80C160 43 171 183 328 96S493 -4 595 30S687 15 700 21V128H0Z"/>
    <path fill="#fff" opacity=".18" d="M0 65Q80 16 239 99T486 80T692 83V125H0Z"/>
    <g stroke="url(#profile-fine)" strokeWidth=".84">
      {Array.from({ length: 21 }, (_, i) => <path key={i}
        d={`M-20 ${55 + i * 4} C100 ${10 + i * 8} 196 ${161 - i * 2.5} 330 ${94 - i * 3.2}
          S485 ${1 + i * 4} 574 ${22 + i * 4} S675 ${47 - i * 3.8} 710 ${22 - i * 3.8}`} />)}
    </g>
  </svg>
}
