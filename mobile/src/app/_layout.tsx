import { useEffect } from 'react'
import { AppState, Platform } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Rubik_400Regular } from '@expo-google-fonts/rubik/400Regular'
import { Rubik_500Medium } from '@expo-google-fonts/rubik/500Medium'
import { Rubik_600SemiBold } from '@expo-google-fonts/rubik/600SemiBold'
import { Rubik_700Bold } from '@expo-google-fonts/rubik/700Bold'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import * as SystemUI from 'expo-system-ui'
import '../lib/store'
import { AuthProvider } from '../lib/auth'
import { CustomerAuthProvider } from '../lib/customerAuth'
import { OverlayHost } from '../kit/overlay'
import { PushWatch } from '../shared/Push'
import { ThemeProvider, useColors } from '../kit/theme'

void SplashScreen.preventAutoHideAsync().catch(() => {})

const client = new QueryClient({
  defaultOptions: {
    queries: {
      // Without a connection a request fails and the screen says so. By default it would wait
      // silently, and an owner with a full day would read "0 appointments".
      networkMode: 'always',
      refetchOnReconnect: true,
      // As on the website: a 4xx won't change on a retry.
      retry: (count, error) => {
        const status = (error as { response?: { status?: number } })?.response?.status
        return !(status !== undefined && status >= 400 && status < 500) && count < 2
      },
    },
    mutations: { networkMode: 'always' },
  },
})
// What is on the screen is read again when the app is opened again. Not settings, hours and
// services: an owner may be in the middle of changing them.
const LIVE = ['appointments', 'my-bookings', 'app-chats', 'app-chat', 'notifications', 'owner-customers', 'feed', 'book-day']

function Screens() {
  const C = useColors()
  useEffect(() => { void SystemUI.setBackgroundColorAsync(C.bg) }, [C.bg])
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />
}

export default function Layout() {
  const [ready, failed] = useFonts({ Rubik_400Regular, Rubik_500Medium, Rubik_600SemiBold, Rubik_700Bold })
  useEffect(() => { if (ready || failed) void SplashScreen.hideAsync().catch(() => {}) }, [ready, failed])
  useEffect(() => {
    if (Platform.OS === 'web') return
    let away = false
    const off = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active')
      if (state === 'background') away = true
      else if (state === 'active' && away) { away = false; for (const key of LIVE) void client.invalidateQueries({ queryKey: [key] }) }
    })
    return () => off.remove()
  }, [])
  if (!ready && !failed) return null
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <QueryClientProvider client={client}>
            <AuthProvider>
              <CustomerAuthProvider>
                <Screens />
                <PushWatch />
                <OverlayHost />
              </CustomerAuthProvider>
            </AuthProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
