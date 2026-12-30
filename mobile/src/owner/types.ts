export type DayHours = { dayOfWeek: number; startTime: string; endTime: string; isActive: boolean }
export type PresetBreak = { dayOfWeek: number; startTime: string; endTime: string }
export type SchedulePreset = { id: string; name: string; createdAt: string; isDefault: boolean; days: DayHours[]; breaks: PresetBreak[] }
export type PresetSchedule = { id: string; presetId: string; presetName: string; startDate: string; endDate: string; applied: boolean }
