import { View, type StyleProp, type ViewStyle } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useCls, useInk } from './box'
import { useEnv } from './env'

// Line icons drawn for the app, one 24x24 path each.
const PATHS = {
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400',
  care: 'M12 5v14M5 12h14M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z',
  glow: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',
  paw: 'M7 11.500a1.700 2 0 1 0 0-4a1.700 2 0 0 0 0 4zM17 11.500a1.700 2 0 1 0 0-4a1.700 2 0 0 0 0 4zM10 7.500a1.500 2 0 1 0 0-4a1.500 2 0 0 0 0 4zM14.500 7.500a1.500 2 0 1 0 0-4a1.500 2 0 0 0 0 4zM12 11.500c-2.500 0-5 3-5 5.500a2.500 2.500 0 0 0 3 2.500c1.300-.4 2.700-.4 4 0a2.500 2.500 0 0 0 3-2.500c0-2.500-2.500-5.500-5-5.500z',
  car: 'M4 17v-4.500l2-6h12l2 6V17zM4 12.500h16M6 17v2.500M18 17v2.500M7.500 14.800h1.500M15 14.800h1.500',
  fit: 'M8 12h8M8 6.500v11M5 8.500v7M16 6.500v11M19 8.500v7M2.500 12H5M19 12h2.500',
  bolt: 'M13 3L5 13.500h6L10.500 21 19 10.500h-6z',
  grid: 'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z',
  play: 'M8 5l11 7-11 7z',
  info: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM12 11v5M12 8v.2',
  sound: 'M4 10v4h3.500L12 18V6L7.500 10zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11',
  mute: 'M4 10v4h3.500L12 18V6L7.500 10zM16 10l4 4M20 10l-4 4',
  insta: 'M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4zM12 8.500a3.500 3.500 0 1 0 0 7a3.500 3.500 0 0 0 0-7zM16.500 7.500v.1',
  whats: 'M12 4a8 8 0 0 0-6.900 12L4 20l4.100-1.100A8 8 0 1 0 12 4zM9 8.800c-.6 1.500 1.700 5.200 5 5.900l1.200-1.300-1.900-1-.8.8c-.9-.4-1.600-1.100-2-2l.8-.8-.9-1.900z',
  book: 'M12 6.500C10 5 7 4.500 4 5v13c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.5-6 0-8 1.500zM12 6.500v13',
  tool: 'M19.500 7.500a4.500 4.500 0 0 1-6 4L7 18a2 2 0 0 1-3-3l6.500-6.500a4.500 4.500 0 0 1 5.500-5.500l-2.500 3 .5 2.500 2.500.5z',
  tag: 'M4 4h8l8.500 8.500-8 8L4 12zM8 7.200a.8.8 0 1 0 0 1.600a.8.8 0 0 0 0-1.600z',
  bag: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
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
  mic: 'M12 4a2.800 2.800 0 0 0-2.800 2.800v4.400a2.800 2.800 0 0 0 5.600 0V6.800A2.800 2.800 0 0 0 12 4zM6 11a6 6 0 0 0 12 0M12 17v3.500M9 20.500h6',
  photos: 'M8 4h12v12H8zM16 16v4H4V8h4',
  photo: 'M4 5h16v14H4zM8.500 8.500a1.300 1.300 0 1 0 0 2.600a1.300 1.300 0 0 0 0-2.600zM4 17l5-4.500 3.500 3 3-2.500 4.500 4',
  pause: 'M8.500 6v12M15.500 6v12',
  doc: 'M6 4h8l4 4v12H6zM9 12h6M9 16h6',
  moon: 'M19 14.500A7.500 7.500 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z',
  out: 'M10 5H5v14h5M10 12h10M16.500 8.500L20 12l-3.500 3.500',
  trash: 'M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  block: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM5.700 5.700l12.600 12.600',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  x: 'M6 6l12 12M18 6L6 18',
  eye: 'M3 12c2.500-4.500 5.500-6.500 9-6.500s6.500 2 9 6.500c-2.500 4.500-5.500 6.500-9 6.500s-6.500-2-9-6.500zM12 9.200a2.800 2.800 0 1 0 0 5.600a2.800 2.800 0 0 0 0-5.600z',
  more: 'M6 12h.1M12 12h.1M18 12h.1',
  target: 'M12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10M12 3v4M12 17v4M3 12h4M17 12h4',
  tack: 'M9 4h6l-1 6 3.500 3.500h-11L10 10zM12 13.500V20',
  edit: 'M5 19l1-4L16 5l3 3L9 18z',
}

export type IconName = keyof typeof PATHS

// The mark takes the colour of the text around it, unless a class or `color` says otherwise.
export default function Icon({ n, s = 22, flip, c = '', color, fill, w = 1.8, style }: { n: IconName; s?: number; flip?: boolean; c?: string; color?: string; fill?: boolean; w?: number; style?: StyleProp<ViewStyle> }) {
  const { rtl } = useEnv()
  const around = useInk()
  const cls = useCls(c)
  const ink = color ?? (cls.text.color as string | undefined) ?? around
  return (
    <View style={[{ width: s, height: s, flexShrink: 0 }, cls.view, flip && rtl && { transform: [{ scaleX: -1 }] }, style]} pointerEvents="none" accessible={false}>
      <Svg width={s} height={s} viewBox="0 0 24 24" fill="none"><Path d={PATHS[n]} stroke={ink} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" fill={fill || c.includes('a-star') ? ink : 'none'} /></Svg>
    </View>
  )
}
