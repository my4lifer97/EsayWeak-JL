// Line icons drawn for the app, one 24x24 path each.
const PATHS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM16.2 16.2L20.5 20.5',
  chat: 'M4 5h16v11H11l-4 4v-4H4z',
  user: 'M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM4.5 20.500c.8-4 3.800-6 7.500-6s6.700 2 7.500 6',
  cal: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500v4M15.500 3.500v4',
  list: 'M4 7l1.500 1.500 3-3M12 7.500h8M4 16l1.500 1.500 3-3M12 16.500h8',
  shop: 'M5 10v10h14V10M3.500 9.500L5.500 4h13l2 5.500zM10 20v-5.500h4V20',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  send: 'M5 12h14M13 6l6 6-6 6',
  share: 'M12 15V4M8 7.500l4-4 4 4M5 12v8h14v-8',
  clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM12 8v4.500l3 2',
  team: 'M9 5a3.500 3.500 0 1 0 0 7a3.500 3.500 0 0 0 0-7zM3 19.500c.5-3.500 3-5 6-5s5.500 1.500 6 5M16 5.500a3 3 0 0 1 0 6M17.500 14.800c2 .6 3.200 2.200 3.500 4.700',
  globe: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.500 1.500h-15zM10 21h4',
  swap: 'M4 8.500h15M15 4.500l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  check: 'M5 12.500l4.500 4.500L19 7',
  pin: 'M12 21c4.500-5 6.500-8 6.500-11a6.500 6.500 0 0 0-13 0c0 3 2 6 6.500 11zM12 8a2 2 0 1 0 0 4a2 2 0 0 0 0-4z',
  wait: 'M7 4h10M7 20h10M8 4c0 5 8 6 8 11v5M16 4c0 5-8 6-8 11v5',
  cut: 'M7 4.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 0 0 0-5zM7 14.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 0 0 0-5zM9 8.500L20 17M9 15.500L20 7',
  star: 'M12 4l2.500 5.100 5.500.8-4 3.900 1 5.600-5-2.700-5 2.700 1-5.600-4-3.900 5.500-.8z',
  heart: 'M12 20C5 15.500 3.500 12 3.500 9a4.300 4.300 0 0 1 8.500-1.200A4.300 4.300 0 0 1 20.500 9c0 3-1.500 6.500-8.500 11z',
  repeat: 'M5 11a6.500 6.500 0 0 1 11.500-3.500L19 10M19 5v5h-5M19 13a6.500 6.500 0 0 1-11.500 3.500L5 14M5 19v-5h5',
  gear: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4M4 12h2M10 12h10M8 10v4',
  filter: 'M4 6h16M7 12h10M10 18h4',
  help: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM9.800 10a2.200 2.200 0 1 1 3.200 2c-.8.4-1 .8-1 1.500M12 16.300v.2',
  plus: 'M12 5v14M5 12h14',
  phone: 'M6 4h3l1.500 4.500L8.500 10a11 11 0 0 0 5.500 5.500l1.500-2L20 15v3a2 2 0 0 1-2 2A14 14 0 0 1 4 6a2 2 0 0 1 2-2z',
  cam: 'M4 8h4l1.500-2.500h5L16 8h4v11H4zM12 10.500a3 3 0 1 0 0 6a3 3 0 0 0 0-6z',
  doc: 'M6 4h8l4 4v12H6zM9 12h6M9 16h6',
  moon: 'M19 14.500A7.500 7.500 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z',
  out: 'M10 5H5v14h5M10 12h10M16.500 8.500L20 12l-3.500 3.500',
  trash: 'M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  x: 'M6 6l12 12M18 6L6 18',
  edit: 'M5 19l1-4L16 5l3 3L9 18z',
}

export type IconName = keyof typeof PATHS

export default function Icon({ n, s = 22, flip, className = '' }: { n: IconName; s?: number; flip?: boolean; className?: string }) {
  return (
    <svg aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${flip ? 'flip' : ''} ${className}`}>
      <path d={PATHS[n]} />
    </svg>
  )
}
