import { createFileRoute, redirect } from '@tanstack/react-router'
import { lastChapter } from '@/lib/lastChapter'

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    // Reopening the PWA / hitting `/` lands back where the reader left off.
    throw redirect({ to: '/$bookNo/$chapterNo', params: lastChapter() })
  },
})
