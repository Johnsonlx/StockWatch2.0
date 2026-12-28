import { useEffect, useState } from 'react'
import { client } from './supabase'

export interface PublicInfo { imprint: string; signup_open: boolean }
let known: PublicInfo | null = null
/** Öffentliche Angaben des Betreibers, auch ohne Anmeldung. null = noch nicht geladen oder Datenbank ohne diese Funktion. */
export function usePublicInfo(): PublicInfo | null {
  const [info, setInfo] = useState(known)
  useEffect(() => { let on = true; void client?.rpc('public_info').then(({ data }) => { if (on && data) { known = data as PublicInfo; setInfo(known) } }, () => {}); return () => { on = false } }, [])
  return info
}
