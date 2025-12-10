import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { getLicenseByKey, disableApiKey, saveLicense } from '../shared/dynamodb';
import { deleteApiKey } from '../shared/openrouter';
import { createResponse, errorResponse, verifyWebhookSignature } from '../shared/utils';

const ssmClient = new SSMClient({ region: process.env.AWS_REGION || 'eu-west-1' });

let cachedWebhookSecret: string | null = null;

async function getWebhookSecret(): Promise<string> {
  if (cachedWebhookSecret) {
    return cachedWebhookSecret;
  }

  const result = await ssmClient.send(
    new GetParameterCommand({
      Name: process.env.WEBHOOK_SECRET_PARAM!,
      WithDecryption: true,
    })
  );

  cachedWebhookSecret = result.Parameter?.Value || '';
  return cachedWebhookSecret;
}

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  console.log('Webhook request received', { headers: event.headers });

  try {
    if (!event.body) {
      return errorResponse(400, 'Request body is required');
    }

    // Verify webhook signature
    const signature = event.headers['x-signature'] || event.headers['X-Signature'] || '';
    const webhookSecret = await getWebhookSecret();

    if (!verifyWebhookSignature(event.body, signature, webhookSecret)) {
      console.error('Invalid webhook signature');
      return errorResponse(401, 'Invalid signature');
    }

    const payload = JSON.parse(event.body);

    console.log('Webhook payload', {
      event: payload.meta?.event_name,
      customData: payload.meta?.custom_data
    });

    // Handle different webhook events
    const eventName = payload.meta?.event_name;

    switch (eventName) {
      case 'license_key_created':
        return await handleLicenseKeyCreated(payload);

      case 'license_key_updated':
        return await handleLicenseKeyUpdated(payload);

      case 'subscription_created':
      case 'subscription_updated':
        return await handleSubscriptionEvent(payload);

      case 'subscription_cancelled':
      case 'subscription_expired':
      case 'subscription_paused':
      case 'subscription_unpaused':
        return await handleSubscriptionEvent(payload);

      default:
        console.log('Unhandled webhook event', { eventName });
        return createResponse(200, { message: 'Event received but not processed' });
    }
  } catch (error: any) {
    console.error('Webhook processing error', error);
    return errorResponse(500, 'Internal server error', error.message);
  }
}

async function handleLicenseKeyCreated(payload: any): Promise<APIGatewayProxyResult> {
  console.log('License key created', { payload });
  // Nothing to do on creation, we handle it on activation
  return createResponse(200, { message: 'License key created event received' });
}

async function handleLicenseKeyUpdated(payload: any): Promise<APIGatewayProxyResult> {
  const licenseKey = payload.data?.attributes?.key;
  const status = payload.data?.attributes?.status;
  const disabled = payload.data?.attributes?.disabled;

  if (!licenseKey) {
    return errorResponse(400, 'License key not found in payload');
  }

  console.log('License key updated', { licenseKey, status, disabled });

  const license = await getLicenseByKey(licenseKey);
  if (!license) {
    console.log('License not found in database, skipping', { licenseKey });
    return createResponse(200, { message: 'License not in database, no action needed' });
  }

  // If license is disabled or not active, disable the API key
  if (disabled || status !== 'active') {
    console.log('Disabling license and API key', { licenseKey, status, disabled });

    // Delete OpenRouter API key if it exists
    if (license.ai_details?.openrouter_key_id) {
      try {
        await deleteApiKey(license.ai_details.openrouter_key_id);
        console.log('Deleted OpenRouter API key', { keyId: license.ai_details.openrouter_key_id });
      } catch (error) {
        console.error('Failed to delete OpenRouter API key', error);
      }
    }

    // Disable in database
    await disableApiKey(licenseKey);

    return createResponse(200, { message: 'License disabled successfully' });
  }

  // If license is now active, update the database
  license.status = 'active';
  license.expires_at = payload.data?.attributes?.expires_at || undefined;
  license.lemon_license = payload.data;

  await saveLicense(license);

  console.log('License updated successfully', { licenseKey });

  return createResponse(200, { message: 'License updated successfully' });
}

async function handleSubscriptionEvent(payload: any): Promise<APIGatewayProxyResult> {
  console.log('Subscription event received', { event: payload.meta?.event_name });

  // LemonSqueezy subscriptions are tied to orders and license keys
  // When a subscription is cancelled/expired, the license_key_updated webhook will fire
  // So we just acknowledge this event
  return createResponse(200, { message: 'Subscription event acknowledged' });
}
