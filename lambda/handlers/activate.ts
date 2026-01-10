import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { getVariantConfig } from '../shared/config'
import { getLicenseByInstanceId, getLicenseByKey, saveLicense } from '../shared/dynamodb'
import { activateLicense } from '../shared/lemonsqueezy'
import { mapToResponse } from '../shared/licenseMapper'
import { updateOrCreateOpenRouterKey } from '../shared/openrouterManager'
import type { LemonSqueezyActivateResponse, LicenseData } from '../shared/types'
import { addMonths, createResponse, errorResponse } from '../shared/utils'

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  try {
    if (!event.body) {
      return errorResponse(400, 'Request body is required')
    }

    const { instanceName, licenseKey } = JSON.parse(event.body)

    if (!instanceName || !licenseKey) {
      return errorResponse(400, 'instanceName and licenseKey are required')
    }

    const existingByInstance = await getLicenseByInstanceId(instanceName)
    if (existingByInstance && existingByInstance.licenseKey === licenseKey) {
      console.log('Instance already activated', {
        instanceName,
        existingLicense: existingByInstance.licenseKey,
      })
      return createResponse(200, mapToResponse(existingByInstance))
    }

    const existingByKey = await getLicenseByKey(licenseKey)
    if (existingByKey) {
      console.log('License key already activated', { licenseKey })
      return errorResponse(409, 'License key already activated for a different instance')
    }

    let lemonData: LemonSqueezyActivateResponse
    try {
      lemonData = await activateLicense(licenseKey, instanceName)
    } catch (error: any) {
      console.error('LemonSqueezy activation failed', error)
      return errorResponse(400, 'License activation failed', error.message)
    }

    const variantConfig = getVariantConfig(lemonData.meta.product_id, lemonData.meta.variant_id)

    if (!variantConfig) {
      return errorResponse(400, 'Unknown product or variant')
    }

    const isActive = lemonData.license_key.status === 'active' && lemonData.activated
    const expiresAt = lemonData.license_key.expires_at

    const licenseData: LicenseData = {
      licenseKey,
      instanceId: lemonData.instance.id,
      instanceName: lemonData.instance.name,
      user_name: lemonData.meta.customer_name,
      user_email: lemonData.meta.customer_email,
      ai_mode: variantConfig.product.ai_mode,
      product_id: lemonData.meta.product_id,
      variant_id: lemonData.meta.variant_id,
      status: isActive ? 'active' : 'inactive',
      activated_at: new Date().toISOString(),
      expires_at: expiresAt || undefined,
      lemon_license: lemonData,
    }

    if (isActive && variantConfig.product.ai_mode === 'saas' && variantConfig.variant.credits_usd) {
      const credits = variantConfig.variant.credits_usd
      const keyExpiresAt = calculateKeyExpiration(expiresAt, variantConfig.variant.duration)

      await updateOrCreateOpenRouterKey(licenseData, licenseData.user_email, credits, keyExpiresAt)
    }

    await saveLicense(licenseData)

    return createResponse(200, mapToResponse(licenseData))
  } catch (error: any) {
    console.error('Activation error', error)
    return errorResponse(500, 'Internal server error', error.message)
  }
}

function calculateKeyExpiration(licenseExpiresAt: string | null, _duration: string): Date {
  if (licenseExpiresAt) {
    return new Date(licenseExpiresAt)
  }

  return addMonths(new Date(), 1)
}
