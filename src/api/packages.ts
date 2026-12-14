import { BACKEND_URL } from '../constants/backend'

export type PublicPackage = {
  id: string
  name: string
  description?: string
  maxCameras: number
  priceCents: number
  currency: string
  billingCycle: 'MONTHLY' | 'YEARLY'
}

/** The packages on sale, as the server has them. */
export async function fetchPublicPackages(
  signal?: AbortSignal,
): Promise<PublicPackage[]> {
  const res = await fetch(`${BACKEND_URL}/billing/public/packages`, { signal })
  if (!res.ok) throw new Error(`Packages request failed: ${res.status}`)
  const body = (await res.json()) as { packages: PublicPackage[] }
  return body.packages
}
