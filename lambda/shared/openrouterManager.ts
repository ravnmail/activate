import { createApiKey, getApiKey } from './openrouter'
import type { LicenseData } from './types'

/**
 * Updates or creates OpenRouter API key for a license
 * Handles key expiration and renewal
 */
export async function updateOrCreateOpenRouterKey(
  license: LicenseData,
  email: string,
  credits: number,
  keyExpiresAt: Date
): Promise<void> {
  if (license.ai_details?.openrouter_key_id) {
    try {
      const existingKey = await getApiKey(license.ai_details.openrouter_key_id)
      const now = new Date()
      const keyExpiresDate = new Date(existingKey.expires_at || keyExpiresAt)

      // Only create new key if existing key has ALREADY expired
      if (keyExpiresDate < now) {
        console.log('OpenRouter API key expired, creating new one', {
          licenseKey: license.licenseKey,
          expiredAt: keyExpiresDate.toISOString(),
        })

        const newKey = await createApiKey(email, credits, keyExpiresAt)

        license.ai_details = {
          openrouter_key_id: newKey.hash,
          token: newKey.token,
          limit: newKey.limit,
          limit_remaining: newKey.limit_remaining,
          expires_at: newKey.expires_at || keyExpiresAt.toISOString(),
        }
      } else {
        // Key is still valid, just update the details from OpenRouter
        license.ai_details = {
          openrouter_key_id: existingKey.hash,
          token: license.ai_details.token,
          limit: existingKey.limit,
          limit_remaining: existingKey.limit_remaining,
          expires_at: existingKey.expires_at || keyExpiresAt.toISOString(),
        }
      }
    } catch (error) {
      console.error('Failed to get existing key, creating new one', error)
      // Create new key if old one doesn't exist or API call failed
      const newKey = await createApiKey(email, credits, keyExpiresAt)

      license.ai_details = {
        openrouter_key_id: newKey.hash,
        token: newKey.token,
        limit: newKey.limit,
        limit_remaining: newKey.limit_remaining,
        expires_at: newKey.expires_at || keyExpiresAt.toISOString(),
      }
    }
  } else {
    // No existing key, create new one
    console.log('No existing OpenRouter key found, creating one', {
      licenseKey: license.licenseKey,
    })
    const newKey = await createApiKey(email, credits, keyExpiresAt)

    license.ai_details = {
      openrouter_key_id: newKey.hash,
      token: newKey.token,
      limit: newKey.limit,
      limit_remaining: newKey.limit_remaining,
      expires_at: newKey.expires_at || keyExpiresAt.toISOString(),
    }
  }
}

/**
 * Refreshes OpenRouter API key details without creating a new key
 * Used for validating existing keys
 */
export async function refreshOpenRouterKeyDetails(license: LicenseData, fallbackExpiresAt: string): Promise<void> {
  if (!license.ai_details?.openrouter_key_id) {
    return
  }

  try {
    const existingKey = await getApiKey(license.ai_details.openrouter_key_id)
    license.ai_details = {
      openrouter_key_id: existingKey.hash,
      token: license.ai_details.token,
      limit: existingKey.limit,
      limit_remaining: existingKey.limit_remaining,
      expires_at: existingKey.expires_at || fallbackExpiresAt,
    }
  } catch (error) {
    console.error('Failed to refresh OpenRouter key details', error)
    // Keep existing details on error
  }
}

/**
 * Clears AI details from a license (used when license becomes inactive)
 */
export function clearAiDetails(license: LicenseData): void {
  license.ai_details = undefined
}
