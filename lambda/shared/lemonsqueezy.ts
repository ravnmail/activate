import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { LemonSqueezyLicense, LemonSqueezyLicenseInstance } from './types';

const ssmClient = new SSMClient({ region: process.env.AWS_REGION || 'eu-west-1' });

let cachedApiKey: string | null = null;

async function getApiKey(): Promise<string> {
  if (cachedApiKey) {
    return cachedApiKey;
  }

  const result = await ssmClient.send(
    new GetParameterCommand({
      Name: process.env.LEMONSQUEEZY_API_KEY_PARAM!,
      WithDecryption: true,
    })
  );

  cachedApiKey = result.Parameter?.Value || '';
  return cachedApiKey;
}

async function makeRequest<T>(path: string, method: string = 'GET', body?: any): Promise<T> {
  const apiKey = await getApiKey();
  const url = `https://api.lemonsqueezy.com/v1${path}`;

  const response = await fetch(url, {
    method,
    headers: {
      'Accept': 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LemonSqueezy API error: ${response.status} ${errorText}`);
  }

  return response.json();
}

export async function validateLicense(licenseKey: string): Promise<LemonSqueezyLicense> {
  const result = await makeRequest<{ data: LemonSqueezyLicense }>(
    `/licenses/validate`,
    'POST',
    {
      data: {
        type: 'licenses',
        attributes: {
          license_key: licenseKey,
        },
      },
    }
  );

  return result.data;
}

export async function activateLicense(
  licenseKey: string,
  instanceName: string
): Promise<{ license: LemonSqueezyLicense; instance: LemonSqueezyLicenseInstance }> {
  const result = await makeRequest<{
    data: LemonSqueezyLicenseInstance;
    meta: {
      license_key: LemonSqueezyLicense;
    };
  }>(`/licenses/activate`, 'POST', {
    data: {
      type: 'license-activations',
      attributes: {
        license_key: licenseKey,
        instance_name: instanceName,
      },
    },
  });

  return {
    license: result.meta.license_key,
    instance: result.data,
  };
}

export async function deactivateLicense(
  licenseKey: string,
  instanceId: string
): Promise<void> {
  await makeRequest(
    `/licenses/deactivate`,
    'POST',
    {
      data: {
        type: 'license-instances',
        attributes: {
          license_key: licenseKey,
          instance_id: instanceId,
        },
      },
    }
  );
}
