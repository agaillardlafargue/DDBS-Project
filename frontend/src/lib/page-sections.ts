// Sections of the current page, listed in the right column ("On this page").
import { useEffect, useSyncExternalStore } from 'react'

export type Section = { id: string; label: string }

let current: Section[] = []
const listeners = new Set<() => void>()

function set(sections: Section[]) {
  current = sections
  listeners.forEach((listener) => listener())
}

/** Call in a page to list its sections. Each section needs an element with that id. */
export function usePageSections(sections: Section[]) {
  const key = JSON.stringify(sections)
  useEffect(() => {
    const list: Section[] = JSON.parse(key)
    set(list)
    // A link to a section (/articles/16#video): its content arrives after the page loads,
    // too late for the browser's own jump, so scroll once the section is listed.
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (id && list.some((section) => section.id === id)) {
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView())
    }
    return () => set([])
  }, [key])
}

export function useCurrentSections() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
  )
}
