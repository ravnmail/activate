import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { getVariantConfig } from '../shared/config'
import { getLicenseByKey, saveLicense } from '../shared/dynamodb'
import { validateLicense as validateLemonLicense } from '../shared/lemonsqueezy'
import { mapToResponse } from '../shared/licenseMapper'
import { clearAiDetails, refreshOpenRouterKeyDetails, updateOrCreateOpenRouterKey } from '../shared/openrouterManager'
import type { LemonSqueezyValidateResponse, LicenseData } from '../shared/types'
import { addMonths, createResponse, errorResponse, isExpired } from '../shared/utils'

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  try {
    if (!event.body) {
      return errorResponse(400, 'Request body is required')
    }

    const { licenseKey } = JSON.parse(event.body)
    if (!licenseKey) {
      return errorResponse(400, 'licenseKey is required')
    }

    const existingLicense = await getLicenseByKey(licenseKey)
    if (!existingLicense) {
      return errorResponse(404, 'License not found. Please activate first.')
    }

    if (existingLicense.status === 'trial') {
      return handleTrialValidation(existingLicense)
    }

    let lemonData: LemonSqueezyValidateResponse
    try {
      lemonData = await validateLemonLicense(licenseKey, existingLicense.instanceId)
    } catch (error: any) {
      console.error('LemonSqueezy validation failed', error)
      return errorResponse(400, 'License validation failed', error.message)
    }

    const variantConfig = getVariantConfig(lemonData.meta.product_id, lemonData.meta.variant_id)

    if (!variantConfig) {
      return errorResponse(400, 'Unknown product or variant')
    }

    const isActive = lemonData.valid && lemonData.license_key.status === 'active'
    const expiresAt = lemonData.license_key.expires_at

    existingLicense.status = isActive ? 'active' : 'inactive'
    existingLicense.expires_at = expiresAt || undefined
    existingLicense.user_name = lemonData.meta.customer_name
    existingLicense.user_email = lemonData.meta.customer_email
    existingLicense.lemon_license = lemonData

    if (isActive && variantConfig.product.ai_mode === 'saas' && variantConfig.variant.credits_usd) {
      const credits = variantConfig.variant.credits_usd
      const keyExpiresAt = calculateKeyExpiration(expiresAt, variantConfig.variant.duration)

      await updateOrCreateOpenRouterKey(existingLicense, existingLicense.user_email, credits, keyExpiresAt)
    } else if (!isActive) {
      clearAiDetails(existingLicense)
    }

    await saveLicense(existingLicense)

    return createResponse(200, mapToResponse(existingLicense))
  } catch (error: any) {
    console.error('Validation error', error)
    return errorResponse(500, 'Internal server error', error.message)
  }
}

async function handleTrialValidation(license: LicenseData): Promise<APIGatewayProxyResult> {
  if (license.ai_details?.openrouter_key_id) {
    await refreshOpenRouterKeyDetails(license, license.ai_details.expires_at || license.trial_ends_at || '')
  }

  if (isExpired(license.trial_ends_at)) {
    license.status = 'inactive'
    clearAiDetails(license)
    await saveLicense(license)

    return errorResponse(403, 'Trial period has expired')
  }

  await saveLicense(license)
  return createResponse(200, mapToResponse(license))
}

function calculateKeyExpiration(licenseExpiresAt: string | null, _duration: string): Date {
  if (licenseExpiresAt) {
    return new Date(licenseExpiresAt)
  }

  return addMonths(new Date(), 1)
}
