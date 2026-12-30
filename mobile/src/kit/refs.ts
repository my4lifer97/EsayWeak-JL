import type { ComponentRef } from 'react'
import type { ScrollView, TextInput, View } from 'react-native'
// What a ref holds. At: something on the screen a menu can open beside.
export type At = ComponentRef<typeof View>
export type Scroller = ComponentRef<typeof ScrollView>
export type Typing = ComponentRef<typeof TextInput>
