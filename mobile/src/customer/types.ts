export type Appointment = {
  id: string; businessSlug: string; businessName: string
  date: string; startTime: string; endTime: string
  notes: string | null; status: string; cancelToken: string; takesMessages?: boolean; canBook?: boolean
  canChange?: boolean; cancelHoursBefore?: number | null // the business's latest time to cancel or move
  item: {
    id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null; price: number | null
    photoMode?: 'None' | 'OwnerGallery' | 'CustomerUpload' | 'Both'; galleryPhotos?: { id: string; url: string }[] | null; photo?: string | null
  }
  photoUrl: string | null
  createdAt?: string // when it was booked; missing from an older server
}
