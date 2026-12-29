import { useEffect } from 'react'
/** Titel im Browser-Tab, im Verlauf und für Vorleseprogramme. Leer: Eine tiefere Komponente setzt ihn selbst. */
export function usePageTitle(title: string) { useEffect(() => { if (title) document.title = `${title} – StockWatch` }, [title]) }
